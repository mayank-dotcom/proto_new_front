const https = require('https');
const http = require('http');

function webFetch(urlStr, options = {}) {
  return new Promise((resolve, reject) => {
    try {
      const parsedUrl = new URL(urlStr);
      const client = parsedUrl.protocol === 'https:' ? https : http;
      const req = client.get(urlStr, { timeout: options.timeout || 15000 }, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 400) {
            resolve({ content: data, statusCode: res.statusCode, url: urlStr });
          } else {
            reject(new Error(`HTTP ${res.statusCode} fetching ${urlStr}`));
          }
        });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
    } catch (e) { reject(e); }
  });
}

async function webSearch(query) {
  const encoded = encodeURIComponent(query);
  const url = `https://html.duckduckgo.com/html/?q=${encoded}`;
  try {
    const result = await webFetch(url, { timeout: 10000 });
    const html = result.content;
    const results = [];
    const linkRegex = /<a[^>]+class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;

    let linkMatch, snippetMatch;
    const links = [];
    while ((linkMatch = linkRegex.exec(html)) !== null) {
      links.push({ href: linkMatch[1], title: linkMatch[2].replace(/<[^>]*>/g, '') });
    }
    const snippets = [];
    while ((snippetMatch = snippetRegex.exec(html)) !== null) {
      snippets.push(snippetMatch[1].replace(/<[^>]*>/g, ''));
    }

    for (let i = 0; i < Math.min(links.length, 8); i++) {
      results.push({
        title: links[i]?.title || '',
        url: links[i]?.href || '',
        snippet: snippets[i] || '',
      });
    }
    return results;
  } catch (err) {
    throw new Error(`Web search failed: ${err.message}`);
  }
}

module.exports = { webFetch, webSearch };
