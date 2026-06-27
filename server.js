/* =========================================================
   CINELOG 로컬 개발 서버
   - 외부 의존성 없음(Node 내장 http/fs/path만 사용)
   - 실행:  node server.js        (기본 포트 8080)
            node server.js 3000   (포트 지정)
   ========================================================= */
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = Number(process.argv[2]) || process.env.PORT || 8080;

// 확장자별 Content-Type
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const server = http.createServer((req, res) => {
  // 쿼리스트링 제거 + 디코딩
  let urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath === "/") urlPath = "/index.html";

  // 상위 경로 탈출 방지 (../ 차단)
  const safePath = path
    .normalize(urlPath)
    .replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, safePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`\n  CINELOG 로컬 서버 실행 중`);
  console.log(`  ▶  http://localhost:${PORT}\n`);
  console.log(`  종료하려면 Ctrl + C\n`);
});
