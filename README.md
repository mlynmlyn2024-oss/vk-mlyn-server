# ВК «МЛИН» Team Hub

Android-застосунок на Capacitor зі спільним серверним API.

## Функції
- вхід адміністратора та гравців;
- склад, профілі й фото гравців;
- тренування та матчі з голосуванням за присутність;
- тактичний майданчик, ротація;
- мініігри та командні рекорди;
- адміністративне керування складом і подіями.

## Архітектура
- Express API та PostgreSQL;
- паролі зберігаються як scrypt-хеші, сесійні токени — як SHA-256-хеші;
- командні дані захищені авторизацією;
- гравець може змінювати лише власний голос, фото й рекорди;
- Android APK збирається через GitHub Actions.

## Render environment variables
Обов'язкові: DATABASE_URL, ADMIN_LOGIN, ADMIN_PASSWORD.
ADMIN_PASSWORD — випадковий секрет від 14 символів; адміністратор створюється під час першого запуску.
Push потребує Firebase: FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY на сервері та google-services.json у Android-проєкті.

## Android APK
GitHub Actions → Android APK → Run workflow. Результат буде в Artifacts.
Firebase Android package id: ua.vkmlin.teamhub.

## Важливо
Безкоштовна Render PostgreSQL створена 4 грудня 2026 року й закінчується 3 січня 2027 року. Після 14-денного grace period Render видаляє її. Це лише тестова база; не вводь критичні дані команди до перенесення на постійне сховище або резервного копіювання.
Не зберігай паролі, Firebase JSON чи приватні ключі в репозиторії.
