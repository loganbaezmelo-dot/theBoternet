export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const rawUrl = req.query.url;
  if (!rawUrl || typeof rawUrl !== "string") {
    return res.status(400).json({ error: "Missing ?url= parameter" });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return res.status(400).json({ error: "Only http/https URLs allowed" });
    }
  } catch {
    return res.status(400).json({ error: "Invalid URL" });
  }

  // Basic SSRF block for localhost/private IPs
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return res.status(403).json({ error: "Private/local addresses blocked" });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    const upstream = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        "User-Agent": "theBoternet-Browser/1.0 (+https://theboternet.vercel.app)"
      }
    });
    clearTimeout(timer);

    const contentType = upstream.headers.get("content-type") || "";
    const html = await upstream.text();

    if (!contentType.includes("html")) {
      return res.status(200).json({
        url: parsed.toString(),
        title: parsed.hostname,
        snippet: html.slice(0, 1200).trim(),
        links: []
      });
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : parsed.hostname;

    const cleanText = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1200);

    const linkRegex = /href=["'](https?:\/\/[^"']+)["']/gi;
    const links = [];
    let m;
    while ((m = linkRegex.exec(html)) !== null && links.length < 6) {
      if (!links.includes(m[1])) links.push(m[1]);
    }

    return res.status(200).json({
      url: parsed.toString(),
      status: upstream.status,
      title,
      snippet: cleanText,
      links
    });
  } catch (err) {
    return res.status(502).json({
      error: err.name === "AbortError" ? "Fetch timed out" : err.message
    });
  }
}
