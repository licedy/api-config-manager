import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;

function readTextSafe(filePath) {
    try {
        return fs.readFileSync(filePath, 'utf8');
    } catch {
        return '';
    }
}

function getReleaseMeta() {
    let manifest = {};
    try {
        manifest = JSON.parse(readTextSafe(path.join(ROOT_DIR, 'manifest.json')) || '{}');
    } catch {
        manifest = {};
    }

    const rawChangelog = readTextSafe(path.join(ROOT_DIR, 'CHANGELOG.md'));
    const recentChangelog = rawChangelog.split('\n').slice(0, 40).join('\n').trim();

    return {
        name: manifest.display_name || 'API Config Manager',
        version: manifest.version || '1.3.1',
        description: manifest.description || '',
        changelog: recentChangelog,
    };
}

const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    if (reqPath === '/preview/meta.json') {
        const body = JSON.stringify(getReleaseMeta());
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
        });
        res.end(body);
        return;
    }

    if (reqPath === '/' || reqPath === '/index.html' || reqPath === '/preview' || reqPath === '/preview/' || reqPath === '/preview/index.html') {
        const html = readTextSafe(path.join(__dirname, 'index.html'));
        res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Release preview server running at http://0.0.0.0:${PORT}`);
});
