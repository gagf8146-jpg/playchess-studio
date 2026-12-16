# PlayChess Studio

Веб-приложение шахмат с обязательным входом через Google, калибровкой рейтинга ELO по пробной катке, ботами (100–3200 ELO), задачами, стрелками подсказок, шкалой оценки и панелью владельца.

## Файлы проекта
- `index.html` — разметка интерфейса и подключение библиотек.
- `style.css` — адаптивные стили и темы доски.
- `firebase-config.js` — ключи вашего проекта Firebase (Authentication -> Google + Realtime Database).
- `app.js` — логика доски, движка ходов, ELO, пробной катки, настроек и панели владельца.

## Как подключить вход через Google и залить на бесплатный хостинг
1. В **Firebase Console** создайте проект, включите **Authentication -> Sign-in method -> Google** и **Realtime Database**.
2. Скопируйте конфигурацию веб-приложения в `firebase-config.js`.
3. Добавьте домен вашего хостинга в **Firebase Authentication -> Settings -> Authorized domains**.
4. Загрузите папку проекта в репозиторий на **GitHub** и подключите бесплатный хостинг (**Cloudflare Pages** или **GitHub Pages**).
