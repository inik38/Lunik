# Лабораторная работа: «Готовим стартап к деплою в продакшен»

> **Зачем эта лабораторная:** сейчас твой проект запускается у тебя на компьютере по адресу `http://127.0.0.1:8000` (или `http://localhost:5173`). Чтобы проект открывался у любого человека по красивому адресу **`https://<твоё-имя>.students.rubik.school`** и автоматически обновлялся после каждого `git push` в `main`, проект нужно привести к единому стандарту.

---

## 📌 Паспорт лабораторной

* **Целевая аудитория:** ученики TeenTech Academy (10 класс).
* **Результат:** репозиторий полностью готов к автоматическому деплою на сервер по HTTPS.
* **Поддерживаемые стеки:**
  1. Python (`FastAPI` или `Flask`) + обычный `HTML/CSS/JS`
  2. Python (`FastAPI` или `Flask`) + `React / Vite`
  3. Python `Telegram-бот` (отдельно или вместе с веб-интерфейсом)
* **Нужен ли Docker на твоём компьютере?** **Нет!** Локально ты проверяешь всё обычным Python и браузером. `Dockerfile` и workflow автодеплоя преподаватель добавит в твой репозиторий готовым Pull Request-ом из шаблонов.

---

## ✅ Сводная карта прогресса

Проходи этапы по порядку. Переходи к следующему только тогда, когда выполнился **проверяемый результат** текущего этапа.

| Этап | Что делаем | Проверяемый результат | Статус |
|---|---|---|---|
| **1. Порядок в репо** | Структура `frontend/`, `backend/`, `requirements.txt`, `.gitignore`, `.env.example` | Чистый список зависимостей, мусор не в Git | `[ ]` |
| **2. Относительные пути и API** | Убираем `localhost:8000`, раздаём статику и API с одного порта | Весь сайт работает на одном порту Python; 0 ошибок в DevTools (`F12`) | `[ ]` |
| **3. Хост, порт и `/api/health`** | `0.0.0.0`, чтение `PORT` из env, эндпоинт `/api/health` | `http://127.0.0.1:8000/api/health` отвечает `200 OK` | `[ ]` |
| **4. Постоянная папка `data/`** | Чтение пути из `DATA_DIR`, никаких `C:\Users\...` | Смена `DATA_DIR` сохраняет файлы в новую папку без ошибок | `[ ]` |
| **5. Секреты и Telegram-боты** | Ключи только в `.env`, проверка `git status` | В репо 0 реальных ключей (`AIza...` / токенов бота) | `[ ]` |
| **6. Сдача на автодеплой** | Заявка преподавателю, секрет (если нужен), Merge PR | Сайт открывается по `https://<slug>.students.rubik.school` с телефона | `[ ]` |

---

## Этап 1. Порядок в репозитории и зависимости

Сервер должен точно знать, какие папки у тебя есть и какие библиотеки установить перед запуском.

### 1.1. Проверь структуру папок
Идеальная структура репозитория:

```text
my-project/
├── .env                 # Твои реальные ключи (ТОЛЬКО локально, в .gitignore!)
├── .env.example         # Шаблон ключей без секретов (лежит в Git)
├── .gitignore           # Исключает .env, .venv, __pycache__, node_modules, data/
├── frontend/            # HTML/CSS/JS или React-проект (package.json + src/)
└── backend/
    ├── server.py        # Главный файл запуска сервера (или main.py / bot.py)
    ├── requirements.txt # Зафиксированные Python-библиотеки (или pyproject.toml + uv.lock)
    └── data/            # (Если нужно) локальные JSON / SQLite / загруженные файлы
```

### 1.2. Зафиксируй зависимости
Сервер создаётся с чистого листа. Если ты поставил библиотеку командой `pip install ...`, но не записал её в файл — при деплое сервер упадёт с `ModuleNotFoundError`.

* **Для Python (`backend/requirements.txt`):**
  Если ты работаешь через `pip` / `.venv`, активируй виртуальное окружение и выгрузи список пакетов, либо проверь, что в `backend/requirements.txt` перечислены **все** используемые библиотеки, например:
  ```text
  fastapi
  uvicorn[standard]
  python-dotenv
  google-genai
  ```
  *(Если используешь `uv`, убедись, что в `backend/` есть актуальные `pyproject.toml` и `uv.lock`.)*
* **Для React / Vite (`frontend/`):**
  Убедись, что в `frontend/` лежат оба файла: `package.json` **и** `package-lock.json` (он появляется после `npm install`).

### 1.3. Проверь `.gitignore`
В корне репозитория обязательно должен быть `.gitignore`, в котором есть минимум:
```gitignore
.env
.env.*
!.env.example
.venv/
venv/
__pycache__/
*.pyc
node_modules/
frontend/dist/
backend/data/
.DS_Store
```

### 🔍 Проверяемый результат 1
- [ ] В `backend/` есть файл `requirements.txt` (или `pyproject.toml` + `uv.lock`).
- [ ] Если есть React — в `frontend/` есть и `package.json`, и `package-lock.json`.
- [ ] В репозитории есть `.gitignore` и `.env.example`.
- [ ] Команда `git status` (или панель Source Control в Antigravity) **не показывает** папки `.venv/`, `node_modules/`, `__pycache__/` и файл `.env`.

---

## Этап 2. Относительные пути и API (подробная практика)

Это самый важный этап лабораторной. Почти все ошибки первого деплоя происходят именно здесь.

### Почему `http://127.0.0.1:8000` сломается в интернете?

Когда ты пишешь на фронтенде:
```javascript
fetch("http://127.0.0.1:8000/api/chat", ...)
```
— ты буквально говоришь браузеру: **«Отправь запрос на компьютер того человека, который сейчас открыл сайт»**.

1. Когда сайт откроет преподаватель или друг с телефона, `127.0.0.1:8000` будет искать сервер **у них в телефоне**, а не на сервере школы. Запрос упадёт с `Failed to fetch`.
2. Даже если написать IP сервера `http://89.58.16.182:8000`, браузер **заблокирует** такой запрос на HTTPS-сайте с ошибкой **Mixed Content** (нельзя с защищённого `https://` стучаться на незащищённый `http://`).

### Решение: один домен и один порт (Same-Origin)

На сервере **один и тот же Python-бэкенд**:
* отвечает на API-запросы `/api/...`;
* и сам отдаёт HTML/CSS/JS фронтенда по адресу `/`.

Тогда фронтенду вообще не нужно знать, на каком домене он запущен (`127.0.0.1:8000` или `anton.students.rubik.school`). Он просто обращается к **относительному пути** `/api/...` — и браузер сам подставит текущий протокол, домен и порт!

---

### Часть 2А. Настраиваем фронтенд (убираем абсолютные адреса)

1. Открой глобальный поиск по проекту в Antigravity (`Cmd + Shift + F` на Mac или `Ctrl + Shift + F` на Windows).
2. Поищи по очереди две фразы:
   * `127.0.0.1`
   * `localhost`
3. Замени все ссылки на бэкенд по таблице:

| ❌ Было (сломается на сервере) | ✅ Стало (работает везде) |
|---|---|
| `fetch("http://127.0.0.1:8000/api/login")` | `fetch("/api/login")` |
| `fetch("http://localhost:8000/api/gemini", ...)` | `fetch("/api/gemini", ...)` |
| `const API_URL = "http://127.0.0.1:8000";` | `const API_URL = "";` *(тогда `${API_URL}/api/...` станет `/api/...`)* |
| `<img src="http://127.0.0.1:8000/images/logo.png">` | `<img src="/images/logo.png">` или `<img src="./images/logo.png">` |
| `href="C:/Users/Anton/project/style.css"` | `href="/style.css"` или `href="./style.css"` |

> [!TIP]
> **Если у тебя обычный HTML + CSS + JS:**
> Не открывай `index.html` двойным кликом как файл (`file:///...`) — в этом режиме пути `/api/...` не работают! Открывай сайт только через запущенный Python-сервер: `http://127.0.0.1:8000`.

#### Если у тебя React + Vite: добавь proxy для локальной разработки
Во время разработки ты привык запускать `npm run dev` (порт `5173`) и отдельно Python-бэкенд (порт `8000`). Чтобы `fetch("/api/...")` работал и там, и в продакшене, добавь в `frontend/vite.config.js` (или `vite.config.ts`) блок `server.proxy`:

```javascript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
```
*Теперь локально `npm run dev` сам перенаправит все запросы `/api/*` на Python (`8000`), а на сервере после `npm run build` их обработает сам Python без всякого прокси.*

---

### Часть 2Б. Настраиваем бэкенд (раздаём фронтенд из Python)

Выбери **свой** вариант и добавь код в `backend/server.py` (или `main.py`).

> [!IMPORTANT]
> **Золотое правило порядка роутов:**
> Сначала объявляй все `@app.get("/api/...")` и `@app.post("/api/...")`, и только **в самом конце файла** подключай раздачу HTML/статики! Иначе правило «для любого пути отдай `index.html`» перехватит API-запросы.

#### Вариант 1: FastAPI + обычный HTML / CSS / JS
Если в `frontend/` лежат `index.html`, `style.css`, `app.js`, картинки и т.д.:

```python
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

app = FastAPI()

# 1. Сначала ВСЕ твои API-эндпоинты
@app.get("/api/health")
def health():
    return {"status": "ok"}

# ... остальные @app.get("/api/...") и @app.post("/api/...") ...

# 2. Путь к папке frontend (работает одинаково локально и в Docker)
BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

# 3. В САМОМ КОНЦЕ: раздаём все статические файлы (index.html, css, js, картинки)
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
```
*Что делает `html=True`: при заходе на `/` сервер автоматически отдаст `frontend/index.html`, а при запросе `/style.css` или `/app.js` — файлы из `frontend/`.*

#### Вариант 2: FastAPI + React / Vite (Single Page Application)
После сборки `npm run build` готовый сайт появляется в папке `frontend/dist/`. Нужно, чтобы FastAPI отдавал файлы из `frontend/dist/`, а на неизвестные клиентские роуты (например `/profile` или `/chat/1`) возвращал `index.html`, но **не перехватывал** `/api/...`:

```python
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

app = FastAPI()

# 1. Сначала ВСЕ твои API-эндпоинты
@app.get("/api/health")
def health():
    return {"status": "ok"}

# ... остальные @app.get("/api/...") и @app.post("/api/...") ...

# 2. В САМОМ КОНЦЕ: раздача собранного React (frontend/dist)
BASE_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = BASE_DIR / "frontend" / "dist"

if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        # Не отдаём index.html вместо несуществующих API-маршрутов
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="API endpoint not found")

        file_path = (DIST_DIR / full_path).resolve()
        if full_path and file_path.is_file() and DIST_DIR.resolve() in file_path.parents:
            return FileResponse(file_path)

        return FileResponse(DIST_DIR / "index.html")
```

#### Вариант 3: Если твой бэкенд на Flask
```python
from pathlib import Path
from flask import Flask, jsonify, send_from_directory

BASE_DIR = Path(__file__).resolve().parent.parent
# Для обычного HTML укажи "frontend", для собранного React — "frontend/dist"
FRONTEND_DIR = BASE_DIR / "frontend"

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")

@app.get("/api/health")
def health():
    return jsonify({"status": "ok"})

@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_frontend(path: str):
    if path.startswith("api/"):
        return jsonify({"error": "Not found"}), 404
    target = FRONTEND_DIR / path
    if path and target.is_file():
        return send_from_directory(FRONTEND_DIR, path)
    return send_from_directory(FRONTEND_DIR, "index.html")
```

### 🔍 Проверяемый результат 2
Выполни **всё по порядку**:
1. Глобальный поиск (`Cmd/Ctrl + Shift + F`) по папке `frontend/` на слова `127.0.0.1` и `localhost` даёт **0 совпадений** (кроме файла `vite.config.js`, если у тебя React).
2. *(Только для React)* Выполни `cd frontend && npm run build` — появилась папка `frontend/dist/`, сборка прошла без ошибок.
3. Останови `Live Server` и `npm run dev`. Запусти **только** Python-бэкенд на порту `8000`.
4. Открой в браузере `http://127.0.0.1:8000` (именно `8000`, не `5500` и не `5173`!):
   - [ ] Страница открылась с красивым оформлением (CSS и картинки загрузились).
   - [ ] Открой DevTools (`F12`) → вкладка **Network** → выполни основное действие на сайте (отправь форму / запрос к Gemini / создай запись).
   - [ ] В **Network** запрос ушёл на относительный URL вида `/api/...` (а при наведении не показывает порт `5500`/`5173`), статус **`200`** (или `201`), а во вкладке **Console** нет красных ошибок про `CORS`, `Mixed Content` или `Failed to fetch`.

---

## Этап 3. Хост `0.0.0.0`, порт из окружения и `/api/health`

Внутри контейнера на сервере адрес `127.0.0.1` виден только самому контейнеру — внешний трафик туда не попадёт. Поэтому сервер должен слушать `0.0.0.0` и брать порт из переменной окружения `PORT`.

### 3.1. Исправь блок запуска в конце файла (`if __name__ == "__main__":`)
Убери `reload=True` из продакшен-запуска и читай `PORT` из окружения:

```python
import os

if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("server:app", host="0.0.0.0", port=port)
```
*(Для Flask: `app.run(host="0.0.0.0", port=int(os.getenv("PORT", "8000")))`.)*

### 3.2. Проверь эндпоинт `/api/health`
При каждом деплое сервер проверяет, что твой контейнер действительно ожил. Для этого должен быть быстрый GET-маршрут без обращения к Gemini API и без авторизации:

```python
@app.get("/api/health")
def health():
    return {"status": "ok"}
```

### 🔍 Проверяемый результат 3
- [ ] В запуске сервера указан `host="0.0.0.0"` (или в команде `uvicorn` в шаблоне).
- [ ] Открытие `http://127.0.0.1:8000/api/health` в браузере возвращает статус **`200 OK`** и JSON `{"status": "ok"}`.

---

## Этап 4. Постоянная папка `data/` (чтобы данные не пропадали)

### Почему это важно
При каждом новом деплое старый контейнер **удаляется**, а на его место встаёт новый. Всё, что программа записала просто внутрь папки с кодом, исчезнет — **кроме** специальной папки, которую сервер монтирует снаружи.

На сервере это будет путь `/app/data`, переданный через переменную окружения `DATA_DIR`.

### Как правильно работать с файлами данных
Никогда не пиши жёсткие пути вроде `C:\Users\Anton\...` или `/home/kasm-user/...`. Используй `pathlib` и переменную `DATA_DIR`:

```python
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("DATA_DIR", str(BASE_DIR / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = DATA_DIR / "app.db"        # если SQLite
NOTES_FILE = DATA_DIR / "notes.json" # если JSON
```

* Локально (когда `DATA_DIR` не задана) всё сохранится рядом со скриптом в `backend/data/`.
* На сервере (когда задана `DATA_DIR=/app/data`) всё сохранится на постоянный диск сервера и переживёт любой `git push`.

### 🔍 Проверяемый результат 4
- [ ] В коде нет ни одного абсолютного пути к компьютеру (`C:\`, `/Users/`, `/home/`).
- [ ] Все операции чтения/записи данных (JSON, SQLite, загрузки) идут через `DATA_DIR`.
- [ ] Если запустить сервер с другой переменной, например в терминале:
  `DATA_DIR=/tmp/test_data python server.py` *(или `$env:DATA_DIR="C:\temp\test_data"; python server.py` в PowerShell)* — папка создаётся автоматически и данные пишутся туда без `FileNotFoundError`.

---

## Этап 5. Секреты (`GEMINI_API_KEY`) и Telegram-боты

### 5.1. Никаких ключей в коде и на GitHub!
Если залить `GEMINI_API_KEY` в публичный репозиторий, боты на GitHub находят и блокируют/воруют его за **несколько секунд**.

1. Установи `python-dotenv` (и добавь её в `requirements.txt`).
2. Загружай переменные в самом начале `server.py` / `bot.py`:
   ```python
   import os
   from dotenv import load_dotenv

   load_dotenv()

   GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
   if not GEMINI_API_KEY:
       print("⚠️ ВНИМАНИЕ: переменная GEMINI_API_KEY не задана!")
   ```
3. Положи свой ключ только в локальный файл `.env` (он в `.gitignore`):
   ```env
   GEMINI_API_KEY=вставь_свой_ключ_только_в_локальный_env
   ```
4. В `.env.example` (который пойдёт в Git) запиши только **имена** переменных с заглушками:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   # TELEGRAM_BOT_TOKEN=your_telegram_bot_token_here
   ```
5. **Если ты случайно уже коммитил ключ раньше:** просто удалить его из файла недостаточно — он остался в истории Git! Сразу сообщи преподавателю, перевыпусти ключ в Google AI Studio / `@BotFather` и удали старый.

### 5.2. Особые правила для Telegram-ботов
Если в проекте есть Telegram-бот на Python (`aiogram`, `python-telegram-bot`, `pyTelegramBotAPI`):

1. **Токен бота** храни так же, как Gemini-ключ: `os.getenv("TELEGRAM_BOT_TOKEN")`.
2. **Опасность `409 Conflict` (две копии одного бота):**
   Telegram **запрещает** запускать polling с одним и тем же токеном одновременно на твоём ноутбуке и на сервере — бот начнёт падать с ошибкой `Conflict: terminated by other getUpdates request`.
   * Как только бот задеплоится на сервер, **выключи** его локальный запуск у себя.
   * Для дальнейших тестов дома создай в `@BotFather` второго тестового бота (например, `@my_app_dev_bot`) и используй его токен в локальном `.env`.
3. **Если в проекте и сайт, и бот:**
   Удобнее всего запускать бота прямо внутри FastAPI через `lifespan` (асинхронная фоновая задача в одном процессе), либо держать бота отдельным файлом `backend/bot.py`, предупредив об этом преподавателя.

### 🔍 Проверяемый результат 5
- [ ] Поиск по всему проекту (`Cmd/Ctrl + Shift + F`) на `AIza` (начало ключей Gemini) и на часть токена твоего бота даёт **0 совпадений** во всех отслеживаемых Git-файлах (`.env` может быть только локальным и серым/игнорируемым в редакторе).
- [ ] В корне есть файл `.env.example` со списком всех нужных переменных, но **без реальных значений**.
- [ ] `git status` не показывает `.env`.

---

## Этап 6. Сдача на автодеплой и запуск

> **Важно для AI-агента:** по умолчанию публикуй готовые изменения в `main` сразу — push в эту ветку автоматически запускает production-деплой. Если пользователь явно просит не деплоить сейчас, отложить деплой или оставить изменения в отдельной ветке, не переноси их в `main` до следующего запроса.

### 6.1. Подготовь заявку преподавателю
Когда все чекбоксы этапов 1–5 пройдены:
1. Убедись, что последние изменения запушены в ветку `main` на GitHub.
2. Проверь, что репозиторий **Public** (или добавлен аккаунт преподавателя в Collaborators).
3. Отправь преподавателю сообщение по шаблону:
   * **Ссылка на репозиторий:** `https://github.com/<username>/<repo>`
   * **Желаемое имя поддомена:** например, `anton` (`anton.students.rubik.school`)
   * **Тип проекта:** `Python + HTML` / `Python + React` / `Telegram-бот` / `Сайт + Telegram-бот`
   * **Команда запуска бэкенда:** например, `uvicorn server:app` (из папки `backend/`)
   * **Список нужных переменных окружения** (из `.env.example`): например, `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`
   * **Используется ли папка `data/`:** `Да` / `Нет`
   *(Реальные значения ключей передай преподавателю лично, не в GitHub и не в общий чат!)*

### 6.2. Прими Pull Request от преподавателя
Преподаватель (или его агент) создаст на сервере твоё пространство, положит туда твой `.env` и откроет в твоём репозитории **Pull Request** с готовым `Dockerfile`, `.dockerignore` и `.github/workflows/deploy.yml`.

1. *(Только если преподаватель выдал тебе личный `DEPLOY_TOKEN`)*:
   * Открой свой репозиторий на GitHub → **Settings** → **Secrets and variables** → **Actions**.
   * Нажми **New repository secret**.
   * **Name:** `DEPLOY_TOKEN`
   * **Secret:** вставь токен, который выдал преподаватель → **Add secret**.
   *(Если преподаватель скажет, что для твоей группы включено автообновление без токена — этот шаг можно пропустить.)*
2. Перейди во вкладку **Pull requests** в своём репозитории → открой PR → нажми **Merge pull request** → **Confirm merge**.
3. Перейди во вкладку **Actions** и дождись зелёной галочки у workflow.

### 🔍 Проверяемый результат 6 (Финал!)
- [ ] Workflow во вкладке **Actions** завершился с зелёной галочкой.
- [ ] Сайт открывается по `https://<твоё-имя>.students.rubik.school` (проверь в браузере на компьютере и с телефона по мобильному интернету — рядом с адресом должен быть замочек HTTPS).
- [ ] Основные сценарии (форма, API, запрос к Gemini / ответ бота) работают так же, как локально.
- [ ] **Тест автодеплоя и памяти:** измени любую надпись на странице (например, заголовок), сделай commit + push в `main`. Через 1–2 минуты обнови страницу на сайте — надпись обновилась, а старые данные из `data/` никуда не пропали!

---

## 🤖 Бонус: промпт для самопроверки через AI-агента в Antigravity / Cursor

Перед тем как сдавать проект преподавателю, можешь открыть чат с AI-агентом в своём проекте и отправить ему этот промпт:

```text
Проверь мой проект на готовность к деплою на сервер по следующим правилам (не меняй код без моего подтверждения, сначала выведи отчёт):
1. Проверь структуру: есть ли backend/requirements.txt (или pyproject.toml + uv.lock), package-lock.json (если React), .gitignore и .env.example.
2. Найди в frontend/ все упоминания localhost, 127.0.0.1 и абсолютные пути к файлам/API.
3. Проверь, умеет ли Python-бэкенд сам раздавать фронтенд, слушает ли 0.0.0.0 с портом из os.getenv("PORT", "8000"), отключён ли reload=True для продакшена и есть ли GET /api/health, возвращающий {"status": "ok"}.
4. Проверь, что все файлы данных читаются/пишутся через os.getenv("DATA_DIR", ...) и нет жёстких локальных путей.
5. Проверь, что GEMINI_API_KEY и TELEGRAM_BOT_TOKEN берутся через os.getenv() и ни один секрет не захардкожен и не отслеживается Git.
По каждому пункту напиши статус OK или ЧТО НУЖНО ИСПРАВИТЬ.
```
