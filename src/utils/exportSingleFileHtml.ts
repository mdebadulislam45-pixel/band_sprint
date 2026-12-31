export function downloadStandaloneHtml(): void {
  // Clone current DOM state and strip active scripts/sensitive inputs before exporting
  const rootEl = document.getElementById('root');
  let rootHtml = '';
  if (rootEl) {
    const clone = rootEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('script, iframe, object, embed, input[type="password"]').forEach((el) => el.remove());
    clone.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      }
      if (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio') {
        el.removeAttribute('value');
      }
    });
    rootHtml = clone.innerHTML;
  }

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com data: blob:; script-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com;">
  <title>BandSprint — AI IELTS Preparation</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Bricolage+Grotesque:wght@400;500;600;700;800&family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Hind Siliguri','Bricolage Grotesque', system-ui, -apple-system, sans-serif; background-color: #f8fafc; }
    .font-mono { font-family: 'JetBrains Mono', monospace; }
    .perspective-1000 { perspective: 1000px; }
    .transform-style-3d { transform-style: preserve-3d; }
    .backface-hidden { backface-visibility: hidden; }
    .rotate-y-180 { transform: rotateY(180deg); }
  </style>
</head>
<body class="bg-slate-50 text-slate-900 antialiased min-h-dvh">
  <div id="root">${rootHtml}</div>
</body>
</html>`;

  const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bandsprint-standalone.html';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
