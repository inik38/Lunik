import asyncio
import base64
import json
import sqlite3
import tempfile
import unittest
from collections.abc import Generator
from contextlib import closing, contextmanager
from datetime import date, datetime, time as datetime_time, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

import server
from starlette.requests import Request
from server import (
    ASSISTANT_TOOLS,
    AssistantActionRequest,
    AssistantAddTask,
    AssistantChatMessage,
    AssistantChatRequest,
    AssistantContext,
    PlannedBlock,
    PushSubscriptionInput,
    RecurringEvent,
    RecurringEventUpdate,
    ScheduleCompletionUpdate,
    ScheduleTask,
    SleepLogUpdate,
    TaskRescheduleRequest,
    TaskTimeActionRequest,
    UserSettings,
    WeeklyPlanProposal,
    _is_task_recommendation_request,
    _is_quiet_time,
    _is_vague_near_future_date,
    _due_reminder_key,
    _find_task_time_conflict,
    _resolve_task_deadline_date,
    _resolve_task_start_time,
    _suggest_task_slots,
    apply_assistant_action,
    assistant_chat,
    get_settings,
    save_sleep_log,
    save_settings,
)

VALID_PUSH_KEYS = {
    "p256dh": base64.urlsafe_b64encode(b"\x04" + b"x" * 64).decode().rstrip("="),
    "auth": base64.urlsafe_b64encode(b"a" * 16).decode().rstrip("="),
}


@contextmanager
def database_connection() -> Generator[sqlite3.Connection, None, None]:
    with server.connect_db() as connection:
        yield connection


def make_request(
    message: str,
    tasks: list[ScheduleTask] | None = None,
    events: list[RecurringEvent] | None = None,
    planned_blocks: list[PlannedBlock] | None = None,
) -> AssistantChatRequest:
    return AssistantChatRequest(
        messages=[AssistantChatMessage(role="user", content=message)],
        context=AssistantContext(
            tasks=tasks or [],
            events=events or [],
            settings=UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
            ),
            planned_blocks=planned_blocks or [],
        ),
    )


class AssistantScheduleTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_directory = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_directory.name) / "test.sqlite3"
        self.database_patch = patch("server.DATABASE_PATH", self.database_path)
        self.database_patch.start()
        server.initialize_database()

    def tearDown(self) -> None:
        self.database_patch.stop()
        self.temp_directory.cleanup()

    def test_empty_schedule_returns_grounded_recommendation_without_calling_model(self) -> None:
        with (
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(make_request("Что мне сейчас делать?"), {"id": 1})

        self.assertIn("нет невыполненных задач", result["message"])
        self.assertNotIn("Математика", result["message"])
        self.assertNotIn("История", result["message"])
        self.assertNotIn("Физика", result["message"])
        completion.assert_not_called()

    def test_recommendation_uses_an_actual_pending_task(self) -> None:
        task = ScheduleTask(
            id=3,
            title="Подготовить доклад",
            duration="40 минут",
            deadline="Пт",
            done=False,
            deadline_date=date(2026, 11, 27),
        )
        with patch("server._get_user_schedule_tasks", return_value=[task]):
            result = assistant_chat(make_request("С чего начать?", [task]), {"id": 1})

        self.assertEqual(
            result["message"],
            "Из невыполненных задач начни с «Подготовить доклад»: длительность 40 минут, дедлайн 27.11.2026.",
        )

    def test_task_context_for_other_ai_requests_comes_from_database(self) -> None:
        client_task = ScheduleTask(
            id=1,
            title="Неактуальная задача",
            duration="30 минут",
            deadline="Пн",
            priority="low",
            done=False,
        )
        completion_result = {"content": "Понял.", "tool_calls": []}
        with (
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._gemini_chat_completion", return_value=completion_result) as completion,
        ):
            assistant_chat(make_request("Расскажи о моих настройках.", [client_task]), {"id": 1})

        system_message = completion.call_args.args[0][0]["content"]
        context_json = system_message.rsplit("Данные пользователя: ", 1)[1]
        self.assertEqual(json.loads(context_json)["tasks"], [])

    def test_recognizes_common_task_recommendation_phrases(self) -> None:
        self.assertTrue(_is_task_recommendation_request("Что делать сейчас?"))
        self.assertTrue(_is_task_recommendation_request("Какую задачу выбрать?"))
        self.assertFalse(_is_task_recommendation_request("Помоги изменить настройки"))

    def test_resolves_tomorrow_and_numeric_date_followup(self) -> None:
        today = date(2026, 11, 22)
        tomorrow_message = [AssistantChatMessage(role="user", content="Добавь задачу на завтрешнее число")]
        numeric_followup = [
            AssistantChatMessage(role="user", content="Добавь задачу"),
            AssistantChatMessage(role="assistant", content="На какой день недели поставить?"),
            AssistantChatMessage(role="user", content="23"),
        ]

        self.assertEqual(_resolve_task_deadline_date(tomorrow_message, today), date(2026, 11, 23))
        self.assertEqual(_resolve_task_deadline_date(numeric_followup, today), date(2026, 11, 23))

    def test_resolves_nearest_hour_to_start_of_current_hour(self) -> None:
        now = datetime(2026, 11, 28, 20, 14, tzinfo=timezone.utc)
        messages = [
            AssistantChatMessage(role="user", content="Добавь задачу «Показ проекта» на ближайший час")
        ]

        self.assertEqual(_resolve_task_deadline_date(messages, now.date()), now.date())
        self.assertEqual(_resolve_task_start_time(messages, now), "20:00")

    def test_assistant_overrides_missing_nearest_hour_time(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 11, 28, 20, 14)
                return current.replace(tzinfo=tz) if tz else current

        completion_result = {
            "content": "Предлагаю добавить задачу.",
            "tool_calls": [
                {
                    "function": {
                        "name": "add_task",
                        "arguments": json.dumps(
                            {
                                "title": "Показ проекта",
                                "duration": "1 час",
                                "deadline_date": "2026-11-29",
                            },
                            ensure_ascii=False,
                        ),
                    }
                }
            ],
        }
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._gemini_chat_completion", return_value=completion_result),
        ):
            request = make_request("Добавь задачу «Показ проекта» на ближайший час")
            result = assistant_chat(request, {"id": 1})

        arguments = result["proposals"][0]["arguments"]
        self.assertEqual(arguments["deadline_date"], "2026-11-28")
        self.assertEqual(arguments["start_time"], "20:00")

    def test_assistant_deletes_matching_recurring_event_without_calling_model(self) -> None:
        event = RecurringEvent(
            id=7,
            title="Школа",
            category="school",
            weekdays=["Пн", "Вт", "Ср", "Чт"],
            start="08:00",
            end="13:00",
        )
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=[event]),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(
                make_request("Удали все занятия школа с расписания"),
                {"id": 1},
            )

        self.assertEqual(
            result["proposals"],
            [
                {
                    "id": result["proposals"][0]["id"],
                    "action": "delete_recurring_event",
                    "arguments": {"event_id": 7},
                }
            ],
        )
        self.assertIn("удаление постоянных событий", result["message"])
        completion.assert_not_called()

    def test_assistant_can_propose_rescheduling_an_existing_task(self) -> None:
        task = ScheduleTask(
            id=3,
            title="Подготовить доклад",
            duration="40 минут",
            deadline=server.WEEKDAYS[(date.today() + timedelta(days=3)).weekday()],
            deadline_date=date.today() + timedelta(days=3),
            start_time="10:00",
            done=False,
        )
        new_date = task.deadline_date + timedelta(days=1)
        completion_result = {
            "content": "Предлагаю перенести задачу.",
            "tool_calls": [
                {
                    "function": {
                        "name": "reschedule_task",
                        "arguments": json.dumps(
                            {
                                "task_id": task.id,
                                "deadline_date": new_date.isoformat(),
                                "start_time": "12:30",
                            }
                        ),
                    }
                }
            ],
        }

        with (
            patch("server._get_user_schedule_tasks", return_value=[task]),
            patch("server._gemini_chat_completion", return_value=completion_result),
        ):
            result = assistant_chat(
                make_request("Перенеси доклад на следующий день к 12:30", [task]),
                {"id": 1},
            )

        self.assertEqual(len(result["proposals"]), 1)
        self.assertEqual(result["proposals"][0]["action"], "reschedule_task")
        self.assertEqual(
            result["proposals"][0]["arguments"],
            {
                "task_id": task.id,
                "deadline_date": new_date.isoformat(),
                "start_time": "12:30",
            },
        )

    def test_assistant_asks_to_move_task_when_time_is_occupied_by_task(self) -> None:
        existing_task = ScheduleTask(
            id=1,
            title="Старое событие",
            duration="30 мин",
            deadline="Вс",
            deadline_date=date(2026, 11, 29),
            start_time="14:00",
            done=False,
        )
        completion_result = {
            "content": "Предлагаю добавить задачу.",
            "tool_calls": [
                {
                    "function": {
                        "name": "add_task",
                        "arguments": json.dumps(
                            {
                                "title": "Новая задача",
                                "duration": "30 минут",
                                "deadline_date": "2026-11-29",
                                "start_time": "14:00",
                            },
                            ensure_ascii=False,
                        ),
                    }
                }
            ],
        }
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server._get_user_schedule_tasks", return_value=[existing_task]),
            patch("server._gemini_chat_completion", return_value=completion_result),
        ):
            result = assistant_chat(
                make_request("Добавь задачу «Новая задача» на 14:00", [existing_task]),
                {"id": 1},
            )

        self.assertEqual(result["proposals"], [])
        self.assertIn("задача «Старое событие»", result["message"])
        self.assertIn("Перенеси задачу", result["message"])

    def test_assistant_asks_to_move_task_when_time_is_occupied_by_event(self) -> None:
        event = RecurringEvent(
            id=1,
            title="Совещание",
            category="meeting",
            weekdays=["Вс"],
            start="14:00",
            end="15:00",
        )
        completion_result = {
            "content": "Предлагаю добавить задачу.",
            "tool_calls": [
                {
                    "function": {
                        "name": "add_task",
                        "arguments": json.dumps(
                            {
                                "title": "Новая задача",
                                "duration": "30 минут",
                                "deadline_date": "2026-11-29",
                                "start_time": "14:30",
                            },
                            ensure_ascii=False,
                        ),
                    }
                }
            ],
        }
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._gemini_chat_completion", return_value=completion_result),
        ):
            result = assistant_chat(
                make_request("Добавь задачу «Новая задача» на 14:30", events=[event]),
                {"id": 1},
            )

        self.assertEqual(result["proposals"], [])
        self.assertIn("событие «Совещание»", result["message"])
        self.assertIn("Перенеси задачу", result["message"])

    def test_assistant_asks_for_exact_date_for_near_future_range(self) -> None:
        completion_result = {
            "content": "Предлагаю добавить задачу.",
            "tool_calls": [
                {
                    "function": {
                        "name": "add_task",
                        "arguments": json.dumps(
                            {
                                "title": "Подготовиться",
                                "duration": "30 минут",
                                "deadline_date": "2026-11-29",
                            },
                            ensure_ascii=False,
                        ),
                    }
                }
            ],
        }
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._gemini_chat_completion", return_value=completion_result),
        ):
            result = assistant_chat(
                make_request("Добавь задачу «Подготовиться» в ближайшие дни"),
                {"id": 1},
            )

        self.assertEqual(result["proposals"], [])
        self.assertIn("конкретную дату", result["message"])

    def test_near_future_range_requires_an_exact_date(self) -> None:
        self.assertTrue(_is_vague_near_future_date("Добавь задачу в ближайшие дни"))
        self.assertTrue(_is_vague_near_future_date("Добавь задачу на этой неделе"))
        self.assertFalse(_is_vague_near_future_date("Добавь задачу завтра"))

    def test_add_task_tool_requires_exact_date_and_has_no_priority(self) -> None:
        add_task_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "add_task"
        )["function"]["parameters"]
        reschedule_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "reschedule_task"
        )["function"]["parameters"]

        self.assertIn("deadline_date", add_task_tool["required"])
        self.assertNotIn("start_time", add_task_tool["required"])
        self.assertIn("start_time", add_task_tool["properties"])
        self.assertNotIn("priority", add_task_tool["properties"])
        self.assertNotIn("priority", ScheduleTask.model_fields)
        self.assertEqual(
            reschedule_tool["required"],
            ["task_id", "deadline_date", "start_time"],
        )

    def test_existing_tasks_without_start_time_remain_valid(self) -> None:
        task = ScheduleTask(
            id=1,
            title="Подготовиться",
            duration="30 мин",
            deadline="Вс",
            deadline_date=date(2026, 11, 29),
            done=False,
        )

        self.assertIsNone(task.start_time)

    def test_weekly_plan_blocks_use_one_time_dates_and_allow_empty_plan(self) -> None:
        plan_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "set_weekly_plan"
        )["function"]["parameters"]["properties"]["blocks"]

        self.assertNotIn("minItems", plan_tool)
        self.assertIn("date", plan_tool["items"]["properties"])
        self.assertNotIn("day", plan_tool["items"]["properties"])
        self.assertEqual(WeeklyPlanProposal(blocks=[]).blocks, [])

    def test_assistant_context_keeps_planned_block_ids_for_deletion(self) -> None:
        request = make_request("Удали мой блок")
        request.context.planned_blocks = [
            PlannedBlock(
                id=7,
                title="Подготовка",
                date=date(2026, 11, 30),
                start="18:00",
                end="19:00",
            )
        ]
        completion_result = {"content": "Понял.", "tool_calls": []}

        with (
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._gemini_chat_completion", return_value=completion_result) as completion,
        ):
            assistant_chat(request, {"id": 1})

        system_message = completion.call_args.args[0][0]["content"]
        context_json = system_message.rsplit("Данные пользователя: ", 1)[1]
        self.assertEqual(json.loads(context_json)["planned_blocks"][0]["id"], 7)

    def test_sleep_event_can_cross_midnight_but_other_events_cannot(self) -> None:
        sleep = RecurringEvent(
            id=1,
            title="Сон",
            category="sleep",
            weekdays=["Пн"],
            start="22:30",
            end="07:00",
        )
        self.assertEqual(sleep.end, "07:00")

        with self.assertRaises(ValueError):
            RecurringEvent(
                id=2,
                title="Школа",
                category="lesson",
                weekdays=["Пн"],
                start="22:30",
                end="07:00",
            )

        with self.assertRaises(ValueError):
            RecurringEvent(
                id=3,
                title="Сон",
                category="sleep",
                weekdays=["Пн"],
                start="22:30",
                end="22:30",
            )

    def test_school_is_a_supported_recurring_event_type(self) -> None:
        school = RecurringEvent(
            id=1,
            title="Школа",
            category="school",
            weekdays=["Пн"],
            start="08:00",
            end="14:00",
        )
        event_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "add_recurring_event"
        )["function"]["parameters"]["properties"]["category"]["enum"]

        self.assertEqual(school.category, "school")
        self.assertIn("school", event_tool)
        validated_action = server._validate_assistant_action(
            "add_recurring_event",
            {
                "title": "Школа",
                "category": "school",
                "weekdays": ["Пн"],
                "start": "08:00",
                "end": "14:00",
            },
        )
        self.assertEqual(validated_action["category"], "school")

    def test_recurring_event_tool_supports_an_optional_end_date(self) -> None:
        event_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "add_recurring_event"
        )["function"]["parameters"]["properties"]

        self.assertEqual(event_tool["end_date"]["format"], "date")
        validated_action = server._validate_assistant_action(
            "add_recurring_event",
            {
                "title": "Тренировка",
                "category": "training",
                "weekdays": ["Пн", "Ср", "Пт"],
                "start": "18:00",
                "end": "19:00",
                "end_date": "2026-12-31",
            },
        )
        self.assertEqual(validated_action["end_date"], "2026-12-31")

    def test_expired_recurring_event_does_not_conflict_with_a_later_task(self) -> None:
        event = RecurringEvent(
            id=1,
            title="Тренировка",
            category="training",
            weekdays=["Пт"],
            start="18:00",
            end="19:00",
            end_date=date(2026, 12, 31),
        )
        task = AssistantAddTask(
            title="Новая задача",
            duration="30 минут",
            deadline_date=date(2027, 1, 1),
            start_time="18:30",
        )

        self.assertIsNone(_find_task_time_conflict(task, [], [event], []))

    def test_final_overnight_occurrence_conflicts_after_its_end_date(self) -> None:
        event = RecurringEvent(
            id=1,
            title="Сон",
            category="sleep",
            weekdays=["Пн"],
            start="22:30",
            end="07:00",
            end_date=date(2026, 12, 28),
        )
        task = AssistantAddTask(
            title="Утренняя задача",
            duration="30 минут",
            deadline_date=date(2026, 12, 29),
            start_time="01:00",
        )

        self.assertEqual(_find_task_time_conflict(task, [], [event], []), ("событие", "Сон"))

    def test_task_conflict_checks_into_the_following_date(self) -> None:
        task = AssistantAddTask(
            title="Длинная задача",
            duration="2 часа",
            deadline_date=date(2026, 12, 28),
            start_time="23:30",
        )
        next_day_task = ScheduleTask(
            id=1,
            title="Утренняя задача",
            duration="30 минут",
            deadline="Вт",
            done=False,
            deadline_date=date(2026, 12, 29),
            start_time="00:30",
        )

        self.assertEqual(
            _find_task_time_conflict(task, [next_day_task], [], []),
            ("задача", "Утренняя задача"),
        )

    def test_recurring_event_edit_and_delete_tools_require_existing_event_id(self) -> None:
        edit_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "edit_recurring_event"
        )["function"]["parameters"]
        delete_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "delete_recurring_event"
        )["function"]["parameters"]

        self.assertIn("event_id", edit_tool["required"])
        self.assertIn("event_id", delete_tool["required"])
        self.assertEqual(edit_tool["properties"]["event_id"]["minimum"], 1)
        self.assertEqual(delete_tool["properties"]["event_id"]["minimum"], 1)

    def test_exclude_recurring_event_dates_tool_is_registered(self) -> None:
        exclude_tool = next(
            tool for tool in ASSISTANT_TOOLS
            if tool["function"]["name"] == "exclude_recurring_event_dates"
        )["function"]["parameters"]

        self.assertIn("event_id", exclude_tool["required"])
        self.assertEqual(exclude_tool["properties"]["start_date"]["format"], "date")
        self.assertEqual(exclude_tool["properties"]["end_date"]["format"], "date")
        self.assertEqual(exclude_tool["properties"]["dates"]["type"], "array")
        self.assertIn("exclude_recurring_event_dates", server.ASSISTANT_ACTION_MODELS)

    def test_assistant_excludes_recurring_lessons_for_holiday_date_range_without_deleting_event(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        lesson = RecurringEvent(
            id=5,
            title="Математика",
            category="lesson",
            weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"],
            start="09:00",
            end="10:00",
        )
        physics = RecurringEvent(
            id=6,
            title="Физика",
            category="lesson",
            weekdays=["Ср", "Пт"],
            start="11:00",
            end="12:00",
        )
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=[lesson, physics]),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(
                make_request(
                    "У меня новогодние каникулы с 31 декабря по 10 января. Удали с этих дат все мои уроки.",
                    events=[lesson, physics],
                ),
                {"id": 1},
            )

        self.assertEqual(len(result["proposals"]), 2)
        self.assertEqual(
            [proposal["action"] for proposal in result["proposals"]],
            ["exclude_recurring_event_dates", "exclude_recurring_event_dates"],
        )
        self.assertEqual(
            [proposal["arguments"] for proposal in result["proposals"]],
            [
                {"event_id": 5, "start_date": "2026-12-31", "end_date": "2027-01-10"},
                {"event_id": 6, "start_date": "2026-12-31", "end_date": "2027-01-10"},
            ],
        )
        self.assertIn("исключение постоянных событий", result["message"])
        completion.assert_not_called()

    def test_assistant_excludes_recurring_event_using_previous_turn_holiday_dates(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        lesson = RecurringEvent(
            id=5,
            title="Английский",
            category="lesson",
            weekdays=["Пн", "Ср"],
            start="15:00",
            end="16:00",
        )
        request = AssistantChatRequest(
            messages=[
                AssistantChatMessage(role="user", content="У меня каникулы с 31 декабря по 10 января."),
                AssistantChatMessage(role="assistant", content="Хорошо, учту."),
                AssistantChatMessage(role="user", content="Удали с этих дат мои уроки."),
            ],
            context=AssistantContext(
                tasks=[],
                events=[lesson],
                settings=UserSettings(
                    timezone="UTC",
                    preferred_study_time="any",
                    schedule_flexibility="medium",
                    preferred_workload="medium",
                    planning_notes="",
                ),
                planned_blocks=[],
            ),
        )
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=[lesson]),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(request, {"id": 1})

        self.assertEqual(len(result["proposals"]), 1)
        self.assertEqual(result["proposals"][0]["action"], "exclude_recurring_event_dates")
        self.assertEqual(
            result["proposals"][0]["arguments"],
            {"event_id": 5, "start_date": "2026-12-31", "end_date": "2027-01-10"},
        )
        completion.assert_not_called()

    def test_assistant_asks_for_dates_instead_of_deleting_when_date_cue_has_no_dates(self) -> None:
        lesson = RecurringEvent(
            id=5,
            title="Английский",
            category="lesson",
            weekdays=["Пн", "Ср"],
            start="15:00",
            end="16:00",
        )
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=[lesson]),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(
                make_request("Удали мои уроки на каникулы", events=[lesson]),
                {"id": 1},
            )

        self.assertEqual(result["proposals"], [])
        self.assertIn("Уточни конкретные даты", result["message"])
        completion.assert_not_called()

    def test_assistant_excludes_recurring_event_for_single_date_and_same_month_range(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        lesson = RecurringEvent(
            id=3,
            title="История",
            category="lesson",
            weekdays=["Вт", "Чт"],
            start="10:00",
            end="11:00",
        )
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=[lesson]),
            patch("server._gemini_chat_completion"),
        ):
            single = assistant_chat(make_request("Убери уроки на 15.01", events=[lesson]), {"id": 1})
            same_month = assistant_chat(
                make_request("Отмени уроки с 5 по 10 января", events=[lesson]),
                {"id": 1},
            )

        self.assertEqual(
            single["proposals"][0]["arguments"],
            {"event_id": 3, "dates": ["2027-01-15"]},
        )
        self.assertEqual(
            same_month["proposals"][0]["arguments"],
            {"event_id": 3, "start_date": "2027-01-05", "end_date": "2027-01-10"},
        )

    def test_excluded_dates_do_not_conflict_with_tasks_or_planned_blocks(self) -> None:
        event = RecurringEvent(
            id=1,
            title="Математика",
            category="lesson",
            weekdays=["Ср"],
            start="09:00",
            end="10:00",
            excluded_dates=[date(2027, 1, 6)],
        )
        task_on_excluded_day = AssistantAddTask(
            title="Погулять",
            duration="30 минут",
            deadline_date=date(2027, 1, 6),
            start_time="09:15",
        )
        task_on_regular_day = AssistantAddTask(
            title="Погулять",
            duration="30 минут",
            deadline_date=date(2027, 1, 13),
            start_time="09:15",
        )

        self.assertIsNone(_find_task_time_conflict(task_on_excluded_day, [], [event], []))
        self.assertEqual(
            _find_task_time_conflict(task_on_regular_day, [], [event], []),
            ("событие", "Математика"),
        )

    def test_assistant_excludes_all_recurring_events_across_categories_on_dates(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        events = [
            RecurringEvent(id=1, title="Школа", category="school", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"], start="08:00", end="14:00"),
            RecurringEvent(id=2, title="Английский", category="lesson", weekdays=["Вт", "Чт"], start="16:00", end="17:00"),
            RecurringEvent(id=3, title="Тренировка", category="training", weekdays=["Пн", "Ср", "Пт"], start="18:00", end="19:30"),
            RecurringEvent(id=4, title="Сон", category="sleep", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="23:00", end="07:00"),
            RecurringEvent(id=5, title="Подъём", category="wake", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="07:00", end="07:30"),
        ]
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=events),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(
                make_request(
                    "Удали все повторяющиеся события с 31 декабря по 10 января",
                    events=events,
                ),
                {"id": 1},
            )

        self.assertEqual(
            [proposal["action"] for proposal in result["proposals"]],
            ["exclude_recurring_event_dates"] * 5,
        )
        self.assertEqual(
            [proposal["arguments"] for proposal in result["proposals"]],
            [
                {"event_id": event.id, "start_date": "2026-12-31", "end_date": "2027-01-10"}
                for event in events
            ],
        )
        completion.assert_not_called()

    def test_assistant_asks_dates_for_po_datam_and_excludes_all_events_on_followup(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        events = [
            RecurringEvent(id=1, title="Школа", category="school", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"], start="08:00", end="14:00"),
            RecurringEvent(id=2, title="Английский", category="lesson", weekdays=["Вт", "Чт"], start="16:00", end="17:00"),
            RecurringEvent(id=3, title="Тренировка", category="training", weekdays=["Пн", "Ср", "Пт"], start="18:00", end="19:30"),
            RecurringEvent(id=4, title="Сон", category="sleep", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="23:00", end="07:00"),
            RecurringEvent(id=5, title="Подъём", category="wake", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="07:00", end="07:30"),
        ]
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=events),
            patch("server._gemini_chat_completion") as completion,
        ):
            first = assistant_chat(
                make_request("Удали все повторяющиеся события по датам", events=events),
                {"id": 1},
            )
            followup_request = AssistantChatRequest(
                messages=[
                    AssistantChatMessage(role="user", content="Удали все повторяющиеся события по датам"),
                    AssistantChatMessage(role="assistant", content=first["message"]),
                    AssistantChatMessage(role="user", content="29, 30, 31 декабря"),
                ],
                context=AssistantContext(
                    tasks=[],
                    events=events,
                    settings=UserSettings(
                        timezone="UTC",
                        preferred_study_time="any",
                        schedule_flexibility="medium",
                        preferred_workload="medium",
                        planning_notes="",
                    ),
                    planned_blocks=[],
                ),
            )
            second = assistant_chat(followup_request, {"id": 1})

        self.assertEqual(first["proposals"], [])
        self.assertIn("Уточни конкретные даты", first["message"])
        self.assertEqual(
            [proposal["action"] for proposal in second["proposals"]],
            ["exclude_recurring_event_dates"] * 5,
        )
        self.assertEqual(
            [proposal["arguments"] for proposal in second["proposals"]],
            [
                {"event_id": event.id, "dates": ["2026-12-29", "2026-12-30", "2026-12-31"]}
                for event in events
            ],
        )
        completion.assert_not_called()

    def test_assistant_excludes_all_events_when_user_replies_vse_after_clarification(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        events = [
            RecurringEvent(id=1, title="Школа", category="school", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"], start="08:00", end="14:00"),
            RecurringEvent(id=2, title="Английский", category="lesson", weekdays=["Вт", "Чт"], start="16:00", end="17:00"),
            RecurringEvent(id=3, title="Тренировка", category="training", weekdays=["Пн", "Ср", "Пт"], start="18:00", end="19:30"),
        ]
        request = AssistantChatRequest(
            messages=[
                AssistantChatMessage(role="user", content="Удали повторяющиеся события с 31 декабря по 10 января"),
                AssistantChatMessage(role="assistant", content="Нашёл несколько событий. Уточни, какое исключить на выбранные даты."),
                AssistantChatMessage(role="user", content="все"),
            ],
            context=AssistantContext(
                tasks=[],
                events=events,
                settings=UserSettings(
                    timezone="UTC",
                    preferred_study_time="any",
                    schedule_flexibility="medium",
                    preferred_workload="medium",
                    planning_notes="",
                ),
                planned_blocks=[],
            ),
        )
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=events),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(request, {"id": 1})

        self.assertEqual(
            [proposal["arguments"] for proposal in result["proposals"]],
            [
                {"event_id": event.id, "start_date": "2026-12-31", "end_date": "2027-01-10"}
                for event in events
            ],
        )
        completion.assert_not_called()

    def test_assistant_excludes_all_events_even_when_examples_mentioned_with_all(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        events = [
            RecurringEvent(id=1, title="Школа", category="school", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"], start="08:00", end="14:00"),
            RecurringEvent(id=2, title="Английский", category="lesson", weekdays=["Вт", "Чт"], start="16:00", end="17:00"),
            RecurringEvent(id=3, title="Тренировка", category="training", weekdays=["Пн", "Ср", "Пт"], start="18:00", end="19:30"),
            RecurringEvent(id=4, title="Сон", category="sleep", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="23:00", end="07:00"),
        ]
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=events),
            patch("server._gemini_chat_completion") as completion,
        ):
            result = assistant_chat(
                make_request(
                    "У меня там уроки школа, английский и вообще все — убери с 31 декабря по 10 января",
                    events=events,
                ),
                {"id": 1},
            )

        self.assertEqual(
            [proposal["arguments"]["event_id"] for proposal in result["proposals"]],
            [1, 2, 3, 4],
        )
        completion.assert_not_called()

    def test_assistant_expands_partial_gemini_exclusion_proposals_when_user_asked_for_all(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        events = [
            RecurringEvent(id=1, title="Школа", category="school", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"], start="08:00", end="14:00"),
            RecurringEvent(id=2, title="Английский", category="lesson", weekdays=["Вт", "Чт"], start="16:00", end="17:00"),
            RecurringEvent(id=3, title="Тренировка", category="training", weekdays=["Пн", "Ср", "Пт"], start="18:00", end="19:30"),
            RecurringEvent(id=4, title="Сон", category="sleep", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="23:00", end="07:00"),
        ]
        completion_result = {
            "content": "Подготовил предложение.",
            "tool_calls": [
                {
                    "function": {
                        "name": "exclude_recurring_event_dates",
                        "arguments": json.dumps({"event_id": 1, "start_date": "2027-01-05", "end_date": "2027-01-07"}),
                    }
                },
                {
                    "function": {
                        "name": "exclude_recurring_event_dates",
                        "arguments": json.dumps({"event_id": 2, "start_date": "2027-01-05", "end_date": "2027-01-07"}),
                    }
                },
            ],
        }
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=events),
            patch("server._gemini_chat_completion", return_value=completion_result) as completion,
        ):
            result = assistant_chat(
                make_request(
                    "Сделай так, чтобы с 5 по 7 января не было вообще всех событий",
                    events=events,
                ),
                {"id": 1},
            )

        completion.assert_called_once()
        self.assertEqual(
            [proposal["action"] for proposal in result["proposals"]],
            ["exclude_recurring_event_dates"] * 4,
        )
        self.assertEqual(
            [proposal["arguments"] for proposal in result["proposals"]],
            [
                {"event_id": event.id, "start_date": "2027-01-05", "end_date": "2027-01-07"}
                for event in events
            ],
        )

    def test_specific_category_all_phrase_still_filters_to_that_category(self) -> None:
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 26, 10, 0)
                return current.replace(tzinfo=tz) if tz else current

        events = [
            RecurringEvent(id=1, title="Школа", category="school", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт"], start="08:00", end="14:00"),
            RecurringEvent(id=2, title="Английский", category="lesson", weekdays=["Вт", "Чт"], start="16:00", end="17:00"),
            RecurringEvent(id=3, title="Тренировка", category="training", weekdays=["Пн", "Ср", "Пт"], start="18:00", end="19:30"),
            RecurringEvent(id=4, title="Сон", category="sleep", weekdays=["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"], start="23:00", end="07:00"),
        ]
        with (
            patch("server.ZoneInfo", return_value=timezone.utc),
            patch("server.datetime", FixedDateTime),
            patch("server._get_user_schedule_tasks", return_value=[]),
            patch("server._get_user_recurring_events", return_value=events),
            patch("server._gemini_chat_completion") as completion,
        ):
            lessons_only = assistant_chat(
                make_request("Удали с 31 декабря по 10 января все мои уроки", events=events),
                {"id": 1},
            )
            school_only = assistant_chat(
                make_request("Удали все занятия школа с расписания", events=events),
                {"id": 1},
            )

        self.assertEqual(
            [proposal["arguments"]["event_id"] for proposal in lessons_only["proposals"]],
            [2],
        )
        self.assertEqual(
            [proposal["arguments"]["event_id"] for proposal in school_only["proposals"]],
            [1],
        )
        completion.assert_not_called()


class AssistantScheduleMutationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_directory = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_directory.name) / "test.sqlite3"
        self.database_patch = patch("server.DATABASE_PATH", self.database_path)
        self.database_patch.start()
        server.initialize_database()
        with database_connection() as connection:
            connection.execute(
                "INSERT INTO users (id, username, password_hash, created_at) VALUES (1, ?, ?, ?)",
                ("planner", "unused", 0),
            )

    def tearDown(self) -> None:
        self.database_patch.stop()
        self.temp_directory.cleanup()

    def test_theme_setting_persists_and_planning_updates_keep_it(self) -> None:
        with database_connection() as connection:
            connection.execute("DROP TABLE user_settings")
            connection.execute(
                """
                CREATE TABLE user_settings (
                    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    timezone TEXT NOT NULL,
                    sleep_start TEXT NOT NULL,
                    sleep_end TEXT NOT NULL,
                    focus_block_minutes INTEGER NOT NULL,
                    break_minutes INTEGER NOT NULL,
                    preferred_workload TEXT NOT NULL,
                    planning_notes TEXT NOT NULL,
                    updated_at REAL NOT NULL
                )
                """
            )
        server.initialize_database()

        user = {"id": 1}
        self.assertEqual(get_settings(user)["settings"]["theme"], "dark")

        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
                theme="light",
                reminder_minutes_before=30,
                quiet_hours_start="21:00",
                quiet_hours_end="07:00",
            ),
            user,
        )
        self.assertEqual(get_settings(user)["settings"]["theme"], "light")
        self.assertEqual(get_settings(user)["settings"]["reminder_minutes_before"], 30)
        self.assertEqual(get_settings(user)["settings"]["quiet_hours_start"], "21:00")
        self.assertEqual(get_settings(user)["settings"]["quiet_hours_end"], "07:00")

        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="evening",
                schedule_flexibility="high",
                preferred_workload="low",
                planning_notes="",
            ),
            user,
        )
        self.assertEqual(get_settings(user)["settings"]["theme"], "light")

    def test_assistant_settings_update_preserves_theme(self) -> None:
        user = {"id": 1}
        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
                theme="light",
                reminder_minutes_before=30,
                quiet_hours_start="21:00",
                quiet_hours_end="07:00",
            ),
            user,
        )

        apply_assistant_action(
            AssistantActionRequest(
                action="edit_settings",
                arguments={
                    "timezone": "Europe/Moscow",
                    "preferred_study_time": "evening",
                    "schedule_flexibility": "high",
                    "preferred_workload": "low",
                    "planning_notes": "Без занятий поздно вечером",
                },
            ),
            user,
        )

        self.assertEqual(get_settings(user)["settings"]["theme"], "light")
        self.assertEqual(get_settings(user)["settings"]["reminder_minutes_before"], 30)
        self.assertEqual(get_settings(user)["settings"]["quiet_hours_start"], "21:00")
        self.assertEqual(get_settings(user)["settings"]["quiet_hours_end"], "07:00")

    def test_delete_task_removes_it_instead_of_marking_it_done(self) -> None:
        tasks = [
            {"id": 1, "title": "Удалить", "duration": "30 мин", "deadline": "Пн", "done": False},
            {"id": 2, "title": "Оставить", "duration": "20 мин", "deadline": "Вт", "done": False},
        ]
        with database_connection() as connection:
            connection.execute(
                "INSERT INTO user_schedule (user_id, tasks_json, updated_at) VALUES (?, ?, ?)",
                (1, json.dumps(tasks, ensure_ascii=False), 0),
            )

        result = apply_assistant_action(
            AssistantActionRequest(action="delete_task", arguments={"task_id": 1}),
            {"id": 1},
        )

        with database_connection() as connection:
            remaining = json.loads(
                connection.execute(
                    "SELECT tasks_json FROM user_schedule WHERE user_id = 1"
                ).fetchone()["tasks_json"]
            )
        self.assertEqual(result, {"saved": True, "task_id": 1})
        self.assertEqual([task["id"] for task in remaining], [2])

    def test_add_recurring_event_persists_an_end_date(self) -> None:
        result = apply_assistant_action(
            AssistantActionRequest(
                action="add_recurring_event",
                arguments={
                    "title": "Тренировка",
                    "category": "training",
                    "weekdays": ["Пн", "Ср", "Пт"],
                    "start": "18:00",
                    "end": "19:00",
                    "end_date": "2026-12-31",
                },
            ),
            {"id": 1},
        )

        with database_connection() as connection:
            event = connection.execute(
                """
                SELECT title, category, weekdays_json, start_time, end_time, end_date
                FROM recurring_events WHERE user_id = 1
                """
            ).fetchone()

        self.assertEqual(result["event"]["end_date"], "2026-12-31")
        self.assertEqual(event["title"], "Тренировка")
        self.assertEqual(event["end_date"], "2026-12-31")

    def test_add_task_action_saves_exact_date_and_start_time(self) -> None:
        result = apply_assistant_action(
            AssistantActionRequest(
                action="add_task",
                arguments={
                    "title": "Подготовить доклад",
                    "duration": "30 минут",
                    "deadline_date": "2026-11-29",
                    "start_time": "14:00",
                },
            ),
            {"id": 1},
        )

        with database_connection() as connection:
            tasks = json.loads(
                connection.execute(
                    "SELECT tasks_json FROM user_schedule WHERE user_id = 1"
                ).fetchone()["tasks_json"]
            )
        self.assertEqual(result["task"]["deadline_date"], "2026-11-29")
        self.assertEqual(result["task"]["start_time"], "14:00")
        self.assertEqual(tasks[0]["start_time"], "14:00")

    def test_add_task_action_rejects_occupied_time(self) -> None:
        tasks = [
            {
                "id": 1,
                "title": "Старая задача",
                "duration": "30 мин",
                "deadline": "Вс",
                "deadline_date": "2026-11-29",
                "start_time": "14:00",
                "done": False,
            }
        ]
        with database_connection() as connection:
            connection.execute(
                "INSERT INTO user_schedule (user_id, tasks_json, updated_at) VALUES (?, ?, ?)",
                (1, json.dumps(tasks, ensure_ascii=False), 0),
            )

        with self.assertRaises(server.HTTPException) as error:
            apply_assistant_action(
                AssistantActionRequest(
                    action="add_task",
                    arguments={
                        "title": "Новая задача",
                        "duration": "30 минут",
                        "deadline_date": "2026-11-29",
                        "start_time": "14:15",
                    },
                ),
                {"id": 1},
            )

        self.assertEqual(error.exception.status_code, 409)
        self.assertIn("задача «Старая задача»", error.exception.detail)

    def test_schedule_save_rejects_overlapping_tasks_across_dates(self) -> None:
        with self.assertRaises(server.HTTPException) as error:
            server.save_schedule(
                server.ScheduleUpdate(
                    tasks=[
                        ScheduleTask(
                            id=1,
                            title="Длинная задача",
                            duration="2 часа",
                            deadline="Пн",
                            deadline_date=date(2026, 12, 28),
                            start_time="23:30",
                            done=False,
                        ),
                        ScheduleTask(
                            id=2,
                            title="Утренняя задача",
                            duration="30 минут",
                            deadline="Вт",
                            deadline_date=date(2026, 12, 29),
                            start_time="00:30",
                            done=False,
                        ),
                    ]
                ),
                {"id": 1},
            )

        self.assertEqual(error.exception.status_code, 409)
        self.assertIn("Длинная задача", error.exception.detail)

    def test_empty_weekly_plan_clears_all_planned_blocks(self) -> None:
        with database_connection() as connection:
            connection.execute(
                """
                INSERT INTO planned_blocks (user_id, block_id, title, day, start_time, end_time, block_date)
                VALUES (1, 1, 'Удалить', 'Пн', '18:00', '19:00', ?)
                """,
                (date.today().isoformat(),),
            )

        result = apply_assistant_action(
            AssistantActionRequest(action="set_weekly_plan", arguments={"blocks": []}),
            {"id": 1},
        )

        with database_connection() as connection:
            count = connection.execute(
                "SELECT COUNT(*) FROM planned_blocks WHERE user_id = 1"
            ).fetchone()[0]
        self.assertEqual(result, {"saved": True, "blocks_count": 0})
        self.assertEqual(count, 0)

    def test_weekly_plan_keeps_a_block_on_its_exact_date(self) -> None:
        block_date = date.today() + timedelta(days=3)

        result = apply_assistant_action(
            AssistantActionRequest(
                action="set_weekly_plan",
                arguments={
                    "blocks": [
                        {
                            "title": "Подготовка",
                            "date": block_date.isoformat(),
                            "start": "10:00",
                            "end": "11:00",
                        }
                    ]
                },
            ),
            {"id": 1},
        )

        blocks = server.get_planned_blocks({"id": 1})["blocks"]
        self.assertEqual(result, {"saved": True, "blocks_count": 1})
        self.assertEqual(len(blocks), 1)
        self.assertEqual(blocks[0]["date"], block_date.isoformat())
        self.assertNotIn("day", blocks[0])

    def test_direct_weekly_plan_save_rejects_cross_midnight_event_conflict(self) -> None:
        block_date = date.today() + timedelta(days=1)
        event_date = block_date - timedelta(days=1)
        with database_connection() as connection:
            connection.execute(
                """
                INSERT INTO recurring_events (
                    user_id, event_id, title, category, weekdays_json, start_time, end_time, end_date
                ) VALUES (1, 1, 'Сон', 'sleep', ?, '22:30', '07:00', ?)
                """,
                (
                    json.dumps([server.WEEKDAYS[event_date.weekday()]]),
                    event_date.isoformat(),
                ),
            )

        with self.assertRaises(server.HTTPException) as error:
            server.save_planned_blocks(
                WeeklyPlanProposal(
                    blocks=[
                        PlannedBlock(
                            title="Утренняя задача",
                            date=block_date,
                            start="00:30",
                            end="01:30",
                        )
                    ]
                ),
                {"id": 1},
            )

        self.assertEqual(error.exception.status_code, 409)

    def test_delete_planned_block_removes_only_the_selected_block(self) -> None:
        with database_connection() as connection:
            connection.executemany(
                """
                INSERT INTO planned_blocks (user_id, block_id, title, day, start_time, end_time, block_date)
                VALUES (1, ?, ?, 'Пн', '18:00', '19:00', ?)
                """,
                [(1, "Удалить", date.today().isoformat()), (2, "Оставить", date.today().isoformat())],
            )

        result = apply_assistant_action(
            AssistantActionRequest(action="delete_planned_block", arguments={"block_id": 1}),
            {"id": 1},
        )

        with database_connection() as connection:
            remaining = connection.execute(
                "SELECT block_id FROM planned_blocks WHERE user_id = 1"
            ).fetchall()
        self.assertEqual(result, {"saved": True, "block_id": 1})
        self.assertEqual([row["block_id"] for row in remaining], [2])

    def test_edit_recurring_event_updates_only_the_selected_event(self) -> None:
        with database_connection() as connection:
            connection.executemany(
                """
                INSERT INTO recurring_events (
                    user_id, event_id, title, category, weekdays_json, start_time, end_time, end_date
                ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        1,
                        "Изменить",
                        "meeting",
                        json.dumps(["Пн"]),
                        "10:00",
                        "11:00",
                        "2026-12-31",
                    ),
                    (
                        2,
                        "Оставить",
                        "meeting",
                        json.dumps(["Вт"]),
                        "12:00",
                        "13:00",
                        None,
                    ),
                ],
            )

        result = apply_assistant_action(
            AssistantActionRequest(
                action="edit_recurring_event",
                arguments={
                    "event_id": 1,
                    "title": "Новое название",
                    "category": "training",
                    "weekdays": ["Ср", "Чт"],
                    "start": "14:00",
                    "end": "15:30",
                    "end_date": "2026-12-31",
                },
            ),
            {"id": 1},
        )

        with database_connection() as connection:
            events = connection.execute(
                """
                SELECT event_id, title, category, weekdays_json, start_time, end_time, end_date
                FROM recurring_events WHERE user_id = 1 ORDER BY event_id
                """
            ).fetchall()
        self.assertEqual(result["event"]["id"], 1)
        self.assertEqual(result["event"]["title"], "Новое название")
        self.assertEqual(events[0]["category"], "training")
        self.assertEqual(json.loads(events[0]["weekdays_json"]), ["Ср", "Чт"])
        self.assertEqual(events[0]["end_date"], "2026-12-31")
        self.assertEqual(events[1]["title"], "Оставить")

    def test_delete_recurring_event_removes_only_the_selected_event(self) -> None:
        with database_connection() as connection:
            connection.executemany(
                """
                INSERT INTO recurring_events (
                    user_id, event_id, title, category, weekdays_json, start_time, end_time
                ) VALUES (1, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (1, "Удалить", "meeting", json.dumps(["Пн"]), "10:00", "11:00"),
                    (2, "Оставить", "meeting", json.dumps(["Вт"]), "12:00", "13:00"),
                ],
            )

        result = apply_assistant_action(
            AssistantActionRequest(action="delete_recurring_event", arguments={"event_id": 1}),
            {"id": 1},
        )

        with database_connection() as connection:
            remaining = connection.execute(
                "SELECT event_id FROM recurring_events WHERE user_id = 1"
            ).fetchall()
        self.assertEqual(result, {"saved": True, "event_id": 1})
        self.assertEqual([row["event_id"] for row in remaining], [2])

    def test_schedule_completion_persists_and_event_changes_reset_it(self) -> None:
        self.assertEqual(server.get_schedule_completion({"id": 1}), {"completed": False})

        result = server.update_schedule_completion(
            ScheduleCompletionUpdate(completed=True),
            {"id": 1},
        )
        self.assertEqual(result, {"completed": True})
        self.assertEqual(server.get_schedule_completion({"id": 1}), {"completed": True})

        server.save_recurring_events(RecurringEventUpdate(events=[]), {"id": 1})
        self.assertEqual(server.get_schedule_completion({"id": 1}), {"completed": False})

    def test_apply_exclude_recurring_event_dates_persists_and_merges_excluded_dates(self) -> None:
        with database_connection() as connection:
            connection.execute(
                """
                INSERT INTO recurring_events (
                    user_id, event_id, title, category, weekdays_json, start_time, end_time,
                    end_date, excluded_dates_json
                ) VALUES (1, 1, 'Математика', 'lesson', ?, '09:00', '10:00', NULL, ?)
                """,
                (json.dumps(["Пн", "Вт", "Ср", "Чт", "Пт"]), json.dumps(["2026-12-30"])),
            )

        result = apply_assistant_action(
            AssistantActionRequest(
                action="exclude_recurring_event_dates",
                arguments={
                    "event_id": 1,
                    "start_date": "2026-12-31",
                    "end_date": "2027-01-02",
                },
            ),
            {"id": 1},
        )

        self.assertTrue(result["saved"])
        self.assertEqual(
            result["event"]["excluded_dates"],
            ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
        )
        loaded = server.get_recurring_events({"id": 1})["events"]
        self.assertEqual(len(loaded), 1)
        self.assertEqual(
            loaded[0]["excluded_dates"],
            ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
        )
        with database_connection() as connection:
            server._check_planned_block_conflicts(
                connection,
                1,
                [
                    PlannedBlock(
                        title="Отдых",
                        date=date(2027, 1, 1),
                        start="09:00",
                        end="10:00",
                    )
                ],
            )

    def test_edit_recurring_event_preserves_existing_excluded_dates_when_omitted(self) -> None:
        with database_connection() as connection:
            connection.execute(
                """
                INSERT INTO recurring_events (
                    user_id, event_id, title, category, weekdays_json, start_time, end_time,
                    end_date, excluded_dates_json
                ) VALUES (1, 1, 'Математика', 'lesson', ?, '09:00', '10:00', NULL, ?)
                """,
                (json.dumps(["Пн", "Ср"]), json.dumps(["2026-12-31", "2027-01-01"])),
            )

        result = apply_assistant_action(
            AssistantActionRequest(
                action="edit_recurring_event",
                arguments={
                    "event_id": 1,
                    "title": "Алгебра",
                    "category": "lesson",
                    "weekdays": ["Пн", "Ср"],
                    "start": "10:00",
                    "end": "11:00",
                },
            ),
            {"id": 1},
        )

        self.assertEqual(result["event"]["title"], "Алгебра")
        self.assertEqual(result["event"]["excluded_dates"], ["2026-12-31", "2027-01-01"])


class ReminderScheduleTests(unittest.TestCase):
    def test_push_subscriptions_reject_unknown_and_local_hosts(self) -> None:
        for endpoint in (
            "https://example.com/push",
            "https://127.0.0.1/push",
            "http://fcm.googleapis.com/push",
        ):
            with self.subTest(endpoint=endpoint), self.assertRaises(ValueError):
                PushSubscriptionInput(
                    endpoint=endpoint,
                    keys=VALID_PUSH_KEYS,
                )

    def test_reminder_window_respects_start_and_default_deadline_time(self) -> None:
        scheduled_task = ScheduleTask(
            id=1,
            title="Подготовить доклад",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            start_time="12:00",
            done=False,
        )
        self.assertEqual(
            _due_reminder_key(
                scheduled_task,
                datetime(2026, 12, 16, 11, 45, tzinfo=timezone.utc),
                15,
            ),
            "2026-12-16:12:00:15",
        )
        self.assertIsNone(
            _due_reminder_key(
                scheduled_task,
                datetime(2026, 12, 16, 12, 1, tzinfo=timezone.utc),
                15,
            )
        )
        midnight_task = scheduled_task.model_copy(
            update={"deadline_date": date(2026, 12, 17), "start_time": "00:00"}
        )
        self.assertEqual(
            _due_reminder_key(
                midnight_task,
                datetime(2026, 12, 16, 23, 45, tzinfo=timezone.utc),
                15,
            ),
            "2026-12-17:00:00:15",
        )

        task_without_time = scheduled_task.model_copy(update={"start_time": None})
        self.assertEqual(
            _due_reminder_key(
                task_without_time,
                datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc),
                15,
            ),
            "2026-12-16:09:00:15",
        )
        self.assertIsNone(
            _due_reminder_key(
                task_without_time,
                datetime(2026, 12, 16, 8, 59, tzinfo=timezone.utc),
                15,
            )
        )

    def test_quiet_hours_support_overnight_and_same_day_ranges(self) -> None:
        self.assertTrue(
            _is_quiet_time(datetime(2026, 12, 16, 23, 0), "22:00", "08:00")
        )
        self.assertTrue(
            _is_quiet_time(datetime(2026, 12, 16, 7, 59), "22:00", "08:00")
        )
        self.assertFalse(
            _is_quiet_time(datetime(2026, 12, 16, 8, 0), "22:00", "08:00")
        )
        self.assertTrue(
            _is_quiet_time(datetime(2026, 12, 16, 13, 0), "12:00", "14:00")
        )

    def test_reschedule_slots_skip_tasks_events_and_planned_blocks(self) -> None:
        task = ScheduleTask(
            id=1,
            title="Домашняя работа",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            done=False,
        )
        existing_task = task.model_copy(
            update={"id": 2, "title": "Уроки", "start_time": "09:00"}
        )
        event = RecurringEvent(
            id=1,
            title="Школа",
            category="school",
            weekdays=["Ср"],
            start="08:00",
            end="09:00",
        )
        planned_block = PlannedBlock(
            id=1,
            title="Тренировка",
            date=date(2026, 12, 16),
            start="09:30",
            end="10:30",
        )

        slots = _suggest_task_slots(
            task,
            [task, existing_task],
            [event],
            [planned_block],
            datetime(2026, 12, 16, 7, 30, tzinfo=timezone.utc),
        )

        self.assertEqual(slots[0], {"date": "2026-12-16", "start_time": "10:30"})
        self.assertEqual(len(slots), 3)

    def test_reschedule_slots_skip_current_time_and_extend_to_22_00(self) -> None:
        task = ScheduleTask(
            id=1,
            title="Повторить тему",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            start_time="20:30",
            done=False,
        )

        slots = _suggest_task_slots(
            task,
            [task],
            [],
            [],
            datetime(2026, 12, 16, 20, 15, tzinfo=timezone.utc),
        )

        self.assertEqual(
            slots,
            [
                {"date": "2026-12-16", "start_time": "21:00"},
                {"date": "2026-12-16", "start_time": "21:30"},
                {"date": "2026-12-16", "start_time": "22:00"},
            ],
        )

    def test_reschedule_slots_skip_exact_current_minute(self) -> None:
        task = ScheduleTask(
            id=1,
            title="Чтение",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            start_time="08:45",
            done=False,
        )

        slots = _suggest_task_slots(
            task,
            [task],
            [],
            [],
            datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc),
        )

        self.assertEqual(slots[0], {"date": "2026-12-16", "start_time": "09:30"})


class SleepLogTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_directory = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_directory.name) / "sleep.sqlite3"
        self.database_patch = patch("server.DATABASE_PATH", self.database_path)
        self.database_patch.start()
        server.initialize_database()
        with database_connection() as connection:
            connection.execute(
                "INSERT INTO users (id, username, password_hash, created_at) VALUES (1, ?, ?, ?)",
                ("planner", "unused", 0),
            )
        save_settings(
            UserSettings(
                timezone="Asia/Tokyo",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
            ),
            {"id": 1},
        )

    def tearDown(self) -> None:
        self.database_patch.stop()
        self.temp_directory.cleanup()

    def test_sleep_log_uses_account_date_and_rejects_future_dates(self) -> None:
        server_date = date.today()

        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls.combine(
                    server_date,
                    datetime_time(16, 0),
                    tzinfo=timezone.utc,
                )
                return current.astimezone(tz) if tz else current.replace(tzinfo=None)

        with patch("server.datetime", FixedDateTime):
            result = save_sleep_log(
                SleepLogUpdate(date=server_date + timedelta(days=1), hours=7.5),
                {"id": 1},
            )

            with self.assertRaises(server.HTTPException) as error:
                save_sleep_log(
                    SleepLogUpdate(date=server_date + timedelta(days=2), hours=7.5),
                    {"id": 1},
                )

        self.assertEqual(result["date"], (server_date + timedelta(days=1)).isoformat())
        self.assertEqual(error.exception.status_code, 422)


class PushReminderDeliveryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_directory = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temp_directory.name) / "push.sqlite3"
        self.database_patch = patch("server.DATABASE_PATH", self.database_path)
        self.database_patch.start()
        server.initialize_database()
        with database_connection() as connection:
            connection.execute(
                "INSERT INTO users (id, username, password_hash, created_at) VALUES (1, ?, ?, ?)",
                ("planner", "unused", 0),
            )
            connection.execute(
                """
                INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at)
                VALUES (1, 'https://push.example.test/1', 'public-key', 'auth-key', 0)
                """
            )

    def tearDown(self) -> None:
        self.database_patch.stop()
        self.temp_directory.cleanup()

    def test_due_push_is_sent_once_per_task_and_subscription(self) -> None:
        task = ScheduleTask(
            id=5,
            title="Подготовить доклад",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            start_time="12:00",
            done=False,
        )
        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
            ),
            {"id": 1},
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 16, 11, 45)
                return current.replace(tzinfo=tz) if tz else current

        with (
            patch("server.VAPID_PRIVATE_KEY", "private-key"),
            patch("server.VAPID_PUBLIC_KEY", "public-key"),
            patch("server.VAPID_SUBJECT", "mailto:test@example.test"),
            patch("server.datetime", FixedDateTime),
            patch("server.webpush") as send_push,
        ):
            server._send_due_reminders()
            server._send_due_reminders()

        self.assertEqual(send_push.call_count, 1)
        payload = json.loads(send_push.call_args.kwargs["data"])
        self.assertEqual(payload["taskId"], 5)
        self.assertEqual(payload["url"], "/?rescheduleTask=5")
        with database_connection() as connection:
            delivery = connection.execute(
                "SELECT status FROM reminder_deliveries WHERE user_id = 1"
            ).fetchone()
        self.assertEqual(delivery["status"], "sent")

    def test_due_push_sends_each_selected_interval_once(self) -> None:
        task = ScheduleTask(
            id=6,
            title="Повторить материал",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            start_time="12:00",
            done=False,
        )
        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
                reminder_minutes_before_list=[30, 15, 5],
            ),
            {"id": 1},
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        class FixedDateTime(datetime):
            current = datetime(2026, 12, 16, 11, 30)

            @classmethod
            def now(cls, tz=None):
                return cls.current.replace(tzinfo=tz) if tz else cls.current

        with (
            patch("server.VAPID_PRIVATE_KEY", "private-key"),
            patch("server.VAPID_PUBLIC_KEY", "public-key"),
            patch("server.VAPID_SUBJECT", "mailto:test@example.test"),
            patch("server.datetime", FixedDateTime),
            patch("server.webpush") as send_push,
        ):
            for moment in (
                datetime(2026, 12, 16, 11, 30),
                datetime(2026, 12, 16, 11, 45),
                datetime(2026, 12, 16, 11, 55),
                datetime(2026, 12, 16, 11, 55),
            ):
                FixedDateTime.current = moment
                server._send_due_reminders()

        self.assertEqual(send_push.call_count, 3)
        with database_connection() as connection:
            deliveries = connection.execute(
                "SELECT reminder_key, status FROM reminder_deliveries WHERE user_id = 1"
            ).fetchall()
        self.assertEqual(len(deliveries), 3)
        self.assertEqual({delivery["status"] for delivery in deliveries}, {"sent"})

    def test_user_settings_round_trip_multiple_reminder_intervals(self) -> None:
        user = {"id": 1}
        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
                reminder_minutes_before_list=[30, 15, 30, 5],
            ),
            user,
        )

        saved = get_settings(user)["settings"]
        self.assertEqual(saved["reminder_minutes_before_list"], [5, 15, 30])
        self.assertEqual(saved["reminder_minutes_before"], 5)

    def test_subscription_saves_timezone_with_push_preferences(self) -> None:
        subscription = PushSubscriptionInput(
            endpoint="https://fcm.googleapis.com/device-2",
            keys=VALID_PUSH_KEYS,
            timezone="Asia/Tokyo",
        )
        with (
            patch("server.VAPID_PRIVATE_KEY", "private-key"),
            patch("server.VAPID_PUBLIC_KEY", "public-key"),
            patch("server.VAPID_SUBJECT", "mailto:test@example.test"),
        ):
            result = server.save_push_subscription(subscription, {"id": 1})

        self.assertEqual(result, {"subscribed": True})
        self.assertEqual(get_settings({"id": 1})["settings"]["timezone"], "Asia/Tokyo")
        self.assertTrue(server.get_push_status({"id": 1})["subscribed"])

    def test_due_reminders_endpoint_returns_current_tasks(self) -> None:
        task = ScheduleTask(
            id=9,
            title="Повторить тему",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            start_time="12:00",
            done=False,
        )
        save_settings(
            UserSettings(
                timezone="UTC",
                preferred_study_time="any",
                schedule_flexibility="medium",
                preferred_workload="medium",
                planning_notes="",
            ),
            {"id": 1},
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                current = cls(2026, 12, 16, 11, 45)
                return current.replace(tzinfo=tz) if tz else current

        with patch("server.datetime", FixedDateTime):
            result = server.get_due_reminders({"id": 1})

        self.assertEqual(len(result["reminders"]), 1)
        self.assertEqual(result["reminders"][0]["task"]["title"], task.title)

    def test_assistant_reschedule_action_persists_the_new_slot(self) -> None:
        due_date = date.today() + timedelta(days=2)
        task = ScheduleTask(
            id=8,
            title="Подготовиться к экзамену",
            duration="45 мин",
            deadline=server.WEEKDAYS[due_date.weekday()],
            deadline_date=due_date,
            start_time="12:00",
            done=False,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})
        moved_date = due_date + timedelta(days=1)

        result = apply_assistant_action(
            AssistantActionRequest(
                action="reschedule_task",
                arguments={
                    "task_id": task.id,
                    "deadline_date": moved_date.isoformat(),
                    "start_time": "14:30",
                },
            ),
            {"id": 1},
        )

        self.assertEqual(result["task"]["deadline_date"], moved_date.isoformat())
        self.assertEqual(result["task"]["start_time"], "14:30")
        self.assertEqual(server._get_user_schedule_tasks(1)[0].deadline_date, moved_date)

    def test_assistant_cannot_reschedule_a_completed_task(self) -> None:
        due_date = date.today() + timedelta(days=2)
        task = ScheduleTask(
            id=8,
            title="Подготовиться к экзамену",
            duration="45 мин",
            deadline=server.WEEKDAYS[due_date.weekday()],
            deadline_date=due_date,
            start_time="12:00",
            done=True,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        with self.assertRaises(server.HTTPException) as error:
            apply_assistant_action(
                AssistantActionRequest(
                    action="reschedule_task",
                    arguments={
                        "task_id": task.id,
                        "deadline_date": (due_date + timedelta(days=1)).isoformat(),
                        "start_time": "14:30",
                    },
                ),
                {"id": 1},
            )

        self.assertEqual(error.exception.status_code, 409)

    def test_task_reschedule_persists_the_selected_slot(self) -> None:
        due_date = date.today() + timedelta(days=2)
        task = ScheduleTask(
            id=8,
            title="Подготовиться к экзамену",
            duration="45 мин",
            deadline=server.WEEKDAYS[due_date.weekday()],
            deadline_date=due_date,
            start_time="12:00",
            done=False,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})
        moved_date = due_date + timedelta(days=1)

        result = server.reschedule_task(
            task.id,
            TaskRescheduleRequest(deadline_date=moved_date, start_time="14:30"),
            {"id": 1},
        )

        self.assertEqual(result["task"]["deadline_date"], moved_date.isoformat())
        self.assertEqual(result["task"]["start_time"], "14:30")
        self.assertEqual(server._get_user_schedule_tasks(1)[0].deadline_date, moved_date)

    def test_task_reschedule_rejects_same_date_and_time(self) -> None:
        due_date = date.today() + timedelta(days=2)
        task = ScheduleTask(
            id=9,
            title="Повторить слова",
            duration="30 мин",
            deadline=server.WEEKDAYS[due_date.weekday()],
            deadline_date=due_date,
            start_time="08:45",
            done=False,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        with self.assertRaises(server.HTTPException) as error:
            server.reschedule_task(
                task.id,
                TaskRescheduleRequest(deadline_date=due_date, start_time="08:45"),
                {"id": 1},
            )

        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(error.exception.detail, "Задача уже запланирована на это время")

    def test_task_time_actions_record_actual_duration_and_extra_time(self) -> None:
        task = ScheduleTask(
            id=10,
            title="Подготовить презентацию",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            done=False,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})
        current_time = datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc)

        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return current_time.astimezone(tz) if tz else current_time

        with patch("server.datetime", FixedDateTime):
            started = server.record_task_time(
                task.id,
                TaskTimeActionRequest(action="start"),
                {"id": 1},
            )
            extended = server.record_task_time(
                task.id,
                TaskTimeActionRequest(action="extend"),
                {"id": 1},
            )
            current_time = current_time + timedelta(minutes=45, seconds=1)
            finished = server.record_task_time(
                task.id,
                TaskTimeActionRequest(action="finish"),
                {"id": 1},
            )

        self.assertEqual(started["task"]["started_at"], "2026-12-16T09:00:00Z")
        self.assertEqual(extended["task"]["extra_time_minutes"], 15)
        self.assertEqual(finished["task"]["actual_duration_minutes"], 46)
        self.assertEqual(finished["task"]["extra_time_minutes"], 15)
        self.assertTrue(finished["task"]["done"])
        self.assertIsNone(finished["task"]["started_at"])
        self.assertEqual(server._get_user_schedule_tasks(1)[0].actual_duration_minutes, 46)

    def test_task_cannot_be_finished_before_it_is_started(self) -> None:
        task = ScheduleTask(
            id=11,
            title="Прочитать главу",
            duration="20 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            done=False,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        with self.assertRaises(server.HTTPException) as error:
            server.record_task_time(
                task.id,
                TaskTimeActionRequest(action="finish"),
                {"id": 1},
            )

        self.assertEqual(error.exception.status_code, 409)

    def test_task_can_be_finished_with_a_manual_duration(self) -> None:
        task = ScheduleTask(
            id=12,
            title="Поиграть в Fortnite",
            duration="30 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            done=False,
            actual_duration_minutes=12,
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        result = server.record_task_time(
            task.id,
            TaskTimeActionRequest(action="finish_manual", duration_minutes=46),
            {"id": 1},
        )

        self.assertTrue(result["task"]["done"])
        self.assertEqual(result["task"]["actual_duration_minutes"], 58)
        self.assertIsNone(result["task"]["started_at"])
        self.assertEqual(server._get_user_schedule_tasks(1)[0].actual_duration_minutes, 58)

    def test_manual_task_finish_requires_duration_and_cannot_override_timer(self) -> None:
        task = ScheduleTask(
            id=13,
            title="Прочитать главу",
            duration="20 мин",
            deadline="Ср",
            deadline_date=date(2026, 12, 16),
            done=False,
            started_at=datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc),
        )
        server.save_schedule(server.ScheduleUpdate(tasks=[task]), {"id": 1})

        with self.assertRaises(server.HTTPException) as missing_duration_error:
            server.record_task_time(
                task.id,
                TaskTimeActionRequest(action="finish_manual"),
                {"id": 1},
            )
        self.assertEqual(missing_duration_error.exception.status_code, 422)

        with self.assertRaises(server.HTTPException) as running_timer_error:
            server.record_task_time(
                task.id,
                TaskTimeActionRequest(action="finish_manual", duration_minutes=25),
                {"id": 1},
            )
        self.assertEqual(running_timer_error.exception.status_code, 409)


class PlannedBlockMigrationTests(unittest.TestCase):
    def test_recurring_event_end_date_column_is_migrated(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            database_path = Path(temporary_directory) / "legacy.sqlite3"
            with closing(sqlite3.connect(database_path)) as connection, connection:
                connection.execute(
                    """
                    CREATE TABLE recurring_events (
                        user_id INTEGER NOT NULL,
                        event_id INTEGER NOT NULL,
                        title TEXT NOT NULL,
                        category TEXT NOT NULL,
                        weekdays_json TEXT NOT NULL,
                        start_time TEXT NOT NULL,
                        end_time TEXT NOT NULL,
                        PRIMARY KEY (user_id, event_id)
                    )
                    """
                )

            with patch("server.DATABASE_PATH", database_path):
                server.initialize_database()
                with database_connection() as connection:
                    columns = {
                        row["name"]
                        for row in connection.execute("PRAGMA table_info(recurring_events)").fetchall()
                    }

            self.assertIn("end_date", columns)

    def test_legacy_weekday_plan_is_migrated_to_one_upcoming_date(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            database_path = Path(temporary_directory) / "legacy.sqlite3"
            with closing(sqlite3.connect(database_path)) as connection, connection:
                connection.execute(
                    """
                    CREATE TABLE planned_blocks (
                        user_id INTEGER NOT NULL,
                        block_id INTEGER NOT NULL,
                        title TEXT NOT NULL,
                        day TEXT NOT NULL,
                        start_time TEXT NOT NULL,
                        end_time TEXT NOT NULL,
                        PRIMARY KEY (user_id, block_id)
                    )
                    """
                )
                connection.execute(
                    """
                    INSERT INTO planned_blocks (user_id, block_id, title, day, start_time, end_time)
                    VALUES (1, 1, 'Математика', 'Пн', '18:00', '19:00')
                    """
                )

            with patch("server.DATABASE_PATH", database_path):
                server.initialize_database()
                today = date.today()
                expected_date = today + timedelta(days=(0 - today.weekday()) % 7)
                with database_connection() as connection:
                    migrated_date = connection.execute(
                        "SELECT block_date FROM planned_blocks WHERE user_id = 1 AND block_id = 1"
                    ).fetchone()["block_date"]

            self.assertEqual(migrated_date, expected_date.isoformat())


class AssistantVoiceInputTests(unittest.TestCase):
    def test_transcribe_endpoint_accepts_recorded_audio_and_uses_gemini(self) -> None:
        body = b"recorded audio"

        async def receive():
            return {"type": "http.request", "body": body, "more_body": False}

        request = Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/assistant/transcribe",
                "headers": [(b"content-type", b"audio/webm;codecs=opus")],
            },
            receive,
        )
        with patch("server._gemini_audio_transcription", return_value="Привет!") as transcription:
            result = asyncio.run(server.transcribe_assistant_audio(request, {"id": 1}))

        self.assertEqual(result, {"text": "Привет!"})
        transcription.assert_called_once_with(body, "audio/webm")

    def test_audio_transcription_sends_audio_to_gemini_and_returns_text(self) -> None:
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = json.dumps({
            "candidates": [{"content": {"parts": [{"text": "  Привет, мир!  "}]}}],
        }).encode("utf-8")

        with (
            patch("server.GEMINI_API_KEY", "test-key"),
            patch("server.GEMINI_MODEL", "gemini-test"),
            patch("server.urllib.request.urlopen", return_value=response) as urlopen,
        ):
            transcript = server._gemini_audio_transcription(b"sample audio", "audio/webm")

        self.assertEqual(transcript, "Привет, мир!")
        request = urlopen.call_args.args[0]
        self.assertIn("/models/gemini-test:generateContent", request.full_url)
        self.assertEqual(request.get_header("X-goog-api-key"), "test-key")
        payload = json.loads(request.data)
        audio_part = payload["contents"][0]["parts"][1]["inline_data"]
        self.assertEqual(audio_part["mime_type"], "audio/webm")
        self.assertEqual(base64.b64decode(audio_part["data"]), b"sample audio")

    def test_audio_transcription_requires_gemini_api_key(self) -> None:
        with patch("server.GEMINI_API_KEY", ""):
            with self.assertRaises(server.HTTPException) as error:
                server._gemini_audio_transcription(b"sample audio", "audio/webm")

        self.assertEqual(error.exception.status_code, 503)

    def test_audio_transcription_rejects_empty_model_response(self) -> None:
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = json.dumps({
            "candidates": [{"content": {"parts": [{"text": "   "}]}}],
        }).encode("utf-8")

        with (
            patch("server.GEMINI_API_KEY", "test-key"),
            patch("server.urllib.request.urlopen", return_value=response),
        ):
            with self.assertRaises(server.HTTPException) as error:
                server._gemini_audio_transcription(b"sample audio", "audio/webm")

        self.assertEqual(error.exception.status_code, 422)


class CredentialsValidationTests(unittest.TestCase):
    def test_credentials_accepts_six_character_password(self) -> None:
        credentials = server.Credentials(username="sergei", password="123456")
        self.assertEqual(credentials.password, "123456")

    def test_credentials_rejects_five_character_password(self) -> None:
        with self.assertRaises(ValueError):
            server.Credentials(username="sergei", password="12345")


if __name__ == "__main__":
    unittest.main()
