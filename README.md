# ВК «МЛИН» Team Hub

Нативний Android-застосунок ВК «Млин» на Capacitor зі спільним серверним API та PostgreSQL.

## Функції
- окремий вхід для адміністратора й гравців;
- командний склад, профілі та фото;
- тренування, матчі й голосування за присутність;
- тактичний майданчик і ротація шести зон;
- мініігри «Прийом» та «Атака» з рейтингами;
- адміністративне керування гравцями й подіями;
- інфраструктура для push-сповіщень через Firebase Cloud Messaging.

## Архітектура
- Node.js / Express API;
- PostgreSQL: облікові записи, хеші паролів, сесії та спільний стан команди;
- серверна авторизація з scrypt-хешами паролів і SHA-256-хешами сесій;
- права гравця обмежені його голосом, фото профілю та власними рекордами;
- Capacitor Android shell; APK збирається GitHub Actions.

## Render
У корені репозиторію є `render.yaml`. API працює як окремий Render Web Service і використовує наявну базу `vk-mlyn-db`.

Обов'язкові змінні сервера:
- `DATABASE_URL` — підтягується з Render Postgres через Blueprint;
- `ADMIN_LOGIN` — логін адміністратора (за замовчуванням `admin`);
- `ADMIN_PASSWORD` — потрібно задати в Render Dashboard; не менше 14 символів.

Для справжніх push-повідомлень додатково потрібні Firebase service-account змінні `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` та Android `google-services.json`.

## Android APK
GitHub Actions → **Android APK** → **Run workflow**. Готовий debug APK з'явиться в Artifacts на 14 днів.

Package ID: `ua.vkmlin.teamhub`.

## Тимчасова тестова база
Безкоштовна Render PostgreSQL `vk-mlyn-db` створена 4 грудня 2026 року. Вона має термін дії до 3 січня 2027 року та не підходить для зберігання єдиної копії важливих даних. Перед реальним використанням потрібні постійний тариф або регулярні резервні копії та план міграції.

Не коміть паролі, Firebase JSON або приватні ключі до репозиторію.

## Офіційна іконка

Офіційний файл `assets/vk-mlyn-icon.png` використовується у заставці, екрані входу, верхній панелі, водяному знаку волейбольного майданчика та PWA manifest. `npm run build:web` створює PWA-іконки 192×192 і 512×512. Після `npx cap sync android` виконай `npm run brand:android`, щоб згенерувати Android launcher icons для всіх density buckets і adaptive icon ресурси.
