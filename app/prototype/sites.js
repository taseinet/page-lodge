// 演示书签使用本地绘制的简化图形，未知站点由页面提供文字占位。
(() => {
    const path = (fill, d) => `<path fill="${fill}" fill-rule="evenodd" d="${d}"/>`;
    const line = (color, width, d) => `<path fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;
    const rect = (fill, x, y, w, h, r) => `<rect fill="${fill}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
    const circle = (fill, x, y, r) => `<circle fill="${fill}" cx="${x}" cy="${y}" r="${r}"/>`;
    const rotate = (angle, shape) => `<g transform="rotate(${angle} 16 16)">${shape}</g>`;

    const blue = '#4285f4', green = '#34a853', yellow = '#fbbc04', red = '#ea4335';
    const white = '#fff', black = '#18191b';
    const icons = {
        'mail.google.com':
            path(blue, 'M1 8.9L7.5 13.8V27H3Q1 27 1 25Z') +
            path(green, 'M31 8.9L24.5 13.8V27H29Q31 27 31 25Z') +
            path(red, 'M7.5 6.1L16 12.5 24.5 6.1V14.1L16 20.5 7.5 14.1Z') +
            path('#c5221f', 'M1 9.2V8.3C1 5.2 4.1 3.6 6.6 5.45L7.5 6.1V14.1Z') +
            path(yellow, 'M31 9.2V8.3C31 5.2 27.9 3.6 25.4 5.45L24.5 6.1V14.1Z'),

        'drive.google.com':
            path(green, 'M10.3 4L16 12.4 11.1 21H1.3Q1.3 19.7 2 18.6Z') +
            path(yellow, 'M21.7 4L16 12.4 20.9 21H30.7Q30.7 19.7 30 18.6Z') +
            path(blue, 'M11 21H21L26 28.6Q25 29.5 22.8 29.5H9.2Q7 29.5 6 28.6Z') +
            path('#188038', 'M10.3 4Q11.2 2.5 13.3 2.5H18.7Q20.8 2.5 21.7 4L16 12.4Z') +
            path('#1967d2', 'M1.3 21Q1.3 22.2 2 23.3L4.5 27Q5 27.8 6 28.6L11.1 21Z') +
            path(red, 'M30.7 21Q30.7 22.2 30 23.3L27.5 27Q27 27.8 26 28.6L20.9 21Z'),

        'notion.so':
            path(black, 'M2 4Q2 2.4 4 2.3L22.8 1Q24 1 25 2L29.8 5.6Q30.5 6.2 30.5 7.7V27Q30.5 29 28.5 29L9 30.7Q7 30.8 6 29.3L2.6 24.8Q2 24 2 23Z') +
            path(white, 'M4.3 4L23.5 2.7 27.7 5.9 8.5 7.1ZM8.5 9L28.4 7.6V27L8.5 28.7Z') +
            path(black, 'M10.5 11L16.3 10.5 23 20.2V11.8L21.4 11.7V10.3L26.6 9.9V11.3L25.2 11.8V24.4Q24 25.5 22 25L14.3 14V24L16.5 24.4V25.5L10.7 26V24.8L12.1 24.3V12.4L10.5 12.3Z'),

        'figma.com':
            path('#f24e1e', 'M16 1V11H11A5 5 0 0 1 11 1Z') +
            path('#ff7262', 'M16 1H21A5 5 0 0 1 21 11H16Z') +
            path('#a259ff', 'M16 11V21H11A5 5 0 0 1 11 11Z') +
            circle('#1abcfe', 21, 16, 5) +
            path('#0acf83', 'M16 21V26A5 5 0 1 1 11 21Z'),

        'github.com':
            circle('#191a1c', 16, 16, 15) +
            path(white, 'M10.7 30V26.7C6 27.6 5.6 23.9 4.3 23.2Q3 21.8 4.9 22.3C7 22.6 6.9 25.8 10.8 24.6Q11 23.1 12 22.5C6.9 21.9 5 19.4 5 14.8Q5 11.9 7 10Q6.3 7.9 7.3 5.8Q9.2 5.6 12.8 7.7Q16 6.9 19.2 7.7Q22.8 5.6 24.7 5.8Q25.7 7.9 25 10Q27 11.9 27 14.8C27 19.4 25.1 21.9 20 22.5Q21.4 23.5 21.4 26V30Q16 32.5 10.7 30Z'),

        'chatgpt.com':
            Array.from({length: 6}, (_, i) => rotate(i * 60,
                line('#161719', 2.25, 'M11.6 18.54V8.24L16.5 5.41A8.3 8.3 0 0 1 28.65 14.63')
            )).join(''),

        'youtube.com':
            path('#f4212a', 'M1 16C1 6 1.7 5.5 16 5.5S31 6 31 16 30.3 26.5 16 26.5 1 26 1 16Z') +
            path(white, 'M13 11.4L21 16 13 20.6Z'),

        'translate.google.com':
            path('#a8adb4', 'M11 7H28Q30.3 7 30.3 9.3V28Q30.3 30.5 28 30.5H13Z') +
            path('#f4f5f6', 'M12.4 8.4H28Q29 8.4 29 9.4V28Q29 29.2 28 29.2H14Z') +
            line('#646b74', 1.65, 'M17 14H27M22 11.8V14M25.3 14Q24 20 18.4 23M18.6 16.7Q21 20.7 26.3 23') +
            path('#2b60ac', 'M13 30.5L11 24H19Z') +
            path(blue, 'M1.5 3.7Q1.5 1.5 3.7 1.5H15.7L20 24H3.7Q1.5 24 1.5 21.8Z') +
            path(white, 'M15.6 11.8V13C15.6 16.5 13.2 19 9.7 19A6.1 6.1 0 1 1 14.1 8.5L12.4 10.1A3.8 3.8 0 1 0 9.7 16.7Q12.4 16.7 13.2 14H9.7V11.8Z'),

        'calendar.google.com':
            rect(white, 6, 6, 20, 20, 2) +
            path(blue, 'M2 5Q2 2 5 2H25V7H7V25H2Z') +
            path('#1967d2', 'M25 2H27Q30 2 30 5V7H25Z') +
            path(yellow, 'M25 7H30V25H25Z') +
            path(green, 'M7 25H25V30H7Z') +
            path('#188038', 'M2 25H7V30H5Q2 30 2 27Z') +
            path(red, 'M25 25H30L25 30Z') +
            line('#2876e3', 1.95, 'M10.4 12.7C12 9.5 17.6 11.3 15.2 14.8Q14.6 15.7 12.8 15.7C17.9 15.5 16.5 22.1 12 20.7Q10.7 20.3 10.1 18.9M18.5 13L21.3 11V20.5'),

        'docs.google.com':
            path('#397ce7', 'M5 3.5Q5 1 7.5 1H19L27 9V28.5Q27 31 24.5 31H7.5Q5 31 5 28.5Z') +
            path('#2061c8', 'M19 9H27V17Z') +
            path('#a4c6ff', 'M19 1L27 9H21Q19 9 19 7Z') +
            path(white, 'M10 14H22V16H10ZM10 18H22V20H10ZM10 22H18V24H10Z'),

        'slack.com':
            ['#36c5f0', '#2eb67d', '#ecb22e', '#e01e5a'].map((color, i) => rotate(i * 90,
                rect(color, 1.5, 9.4, 13.6, 5.8, 2.9) + path(color, 'M15.1 7.3H12.2A2.9 2.9 0 1 1 15.1 4.4Z')
            )).join(''),

        'trello.com':
            rect('#107fc5', 2, 2, 28, 28, 4.5) +
            rect(white, 6, 6, 8.3, 18.8, 1.6) + rect(white, 17.7, 6, 8.3, 11.8, 1.6),

        'dribbble.com':
            circle('#ea5d94', 16, 16, 14.2) +
            '<g fill="none" stroke="#b63468" stroke-width="2.1"><circle cx="16" cy="16" r="13.8"/>' +
            '<path d="M9.5 4Q20 15.6 21.6 28.6M2.3 14.3Q18.1 14.6 25.4 6M5.7 25Q14.1 13.1 29.8 17.7"/></g>',

        'unsplash.com': path(black, 'M11 2H21V10H11ZM2 15H11V22H21V15H30V30H2Z'),

        'pinterest.com':
            circle('#df1228', 16, 16, 15) +
            path(white, 'M10.1 29.9C9.7 26 10.5 23.8 12.2 17.2C10.5 13.4 12.8 10.6 14.9 10.6C18.8 10.6 15.5 16.7 15.5 18.4C15.5 22.1 22.5 21.4 22.5 13.4C22.5 6.3 9.2 6.4 9.2 14.9C9.2 17.3 10.6 17.5 10.1 19.1C9.8 20.7 8.8 19.9 8.3 19.5C3.5 15.1 6.3 5.4 16.4 5.4C21.6 5.4 26 8.8 26 13.9C26 23.2 18 25.9 14.6 21.6C13.6 25.8 13.5 27.1 11 30.2Z'),

        'behance.net':
            rect('#1769ef', 1.5, 1.5, 29, 29, 6) +
            path(white, 'M4.4 9H11Q16.8 9 15.3 14Q15 14.9 13.8 15.5Q16.4 16.2 16 19.3Q15.7 23 11 23H4.4ZM7.5 11.5V14.5H10.7Q12.5 14.5 12.5 13Q12.5 11.5 10.7 11.5ZM7.5 16.9V20.5H11Q13 20.5 13 18.7Q13 16.9 11 16.9ZM18.5 9H26V10.8H18.5ZM27.8 18.6H19.8C20 21.5 23.5 21.6 24.7 19.9H27.5C26.1 25.3 16.8 24.3 16.8 17.9C16.8 10.6 28 9.9 27.8 18.6ZM19.9 16.7H24.8C24.7 13.7 20.2 13.8 19.9 16.7Z'),

        'codepen.io':
            line(black, 2.5, 'M16 2.4L29.5 11.4V20.6L16 29.6 2.5 20.6V11.4ZM2.5 11.4L16 20.6 29.5 11.4M2.5 20.6L16 11.4 29.5 20.6M16 2.4V11.4M16 20.6V29.6'),

        'developer.mozilla.org':
            path(black, 'M1.3 26L8.7 5H12V19L18.1 5H21.4V26H18.4V12L12.2 26H9V12.9L4.6 26Z') +
            path('#2779ee', 'M23.5 23H31V26H23.5Z'),

        'open.spotify.com':
            circle('#1ed760', 16, 16, 15) +
            line('#121716', 2.8, 'M6.5 11.8C13.1 9.7 21.6 10.2 26 13') +
            line('#121716', 2.3, 'M7.7 16.5Q16.8 13.8 24.6 17.8') +
            line('#121716', 1.95, 'M8.7 21.1Q16.4 18.8 23.1 22.3'),

        'bilibili.com':
            line('#f56d99', 3.1, 'M9 3.5L13.5 8M23 3.5L18.5 8') +
            rect('#f56d99', 1, 6.8, 30, 22.8, 6.6) +
            rect(white, 4.6, 10.3, 22.8, 15.8, 3) +
            line('#f56d99', 3, 'M11.2 16V19.4M20.8 16V19.4')
    };

    window.siteIcon = host => Object.hasOwn(icons, host)
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">${icons[host]}</svg>`
        : '';
})();
