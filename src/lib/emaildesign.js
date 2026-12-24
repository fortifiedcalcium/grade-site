/* How the PIN email looks: Siklab's welcome, in the Berry colors. Mail apps ignore stylesheets, themes and web fonts, so this is tables with
   the colors written out, and the headline is a picture (public/email) with its words as alt text. Everything the student needs is text, so
   the email still works when pictures are blocked.
   The words stay the instructor's: the lines "Label: {{Student no.}}" and "Label: {{PIN}}" of the message become the box, a {{Link}} line next
   to them becomes the button, and the rest is shown as written. A message without such lines is shown as text under the same header. */
const INK = "#3a0718", BERRY = "#8c1240", PINK = "#ffd0dc", PALE = "#fff5f6", ORANGE = "#ff8a4c", LILAC = "#dccfff", PEACH = "#ffcf9f";
const FONT = "font-family:Onest,'Helvetica Neue',Helvetica,Arial,sans-serif;";
const MONO = "font-family:Consolas,Menlo,'Courier New',monospace;";
const TEXT = FONT + "font-size:16px;line-height:1.6;color:" + INK + ";";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/g;
const FACT = /^\s*([^:{}]{1,40}?)\s*:\s*\{\{\s*(student no\.|pin|section|link)\s*\}\}\s*$/i;
const table = (attrs, rows) => '<table role="presentation" cellpadding="0" cellspacing="0" ' + attrs + ">" + rows + "</table>";

/* values are escaped (a name with & or < cannot break the email); the PIN and the section are shown in bold */
const fill = (text, values) => esc(text)
  .replace(TOKEN, (_, n) => {
    const key = n.trim().toLowerCase(), v = esc(values[key] ?? "");
    return key === "pin" ? '<b style="' + MONO + 'letter-spacing:2px;">' + v + "</b>" : key === "section" ? "<b>" + v + "</b>" : v;
  })
  .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:' + BERRY + ';font-weight:bold;">$1</a>')
  .replace(/\r?\n/g, "<br>");

const fact = ([, label, token], values) => {
  const key = token.toLowerCase(), pin = key === "pin";
  return '<tr><td style="padding:10px 24px;' + FONT + "font-size:14px;color:" + PINK + ';">' + esc(label) +
    "<div" + (pin ? ' class="pin"' : "") + ' style="' + (pin ? MONO + "font-size:40px;line-height:1.2;letter-spacing:8px;" : "font-size:22px;padding-top:2px;") + 'font-weight:bold;color:#ffffff;">' + esc(values[key] ?? "") + "</div></td></tr>";
};

const button = (link) => table('width="100%" style="margin:18px 0 26px;"', '<tr><td align="center" bgcolor="' + ORANGE + '" style="border-radius:28px;"><a href="' + esc(link) + '" style="display:block;padding:16px 28px;' + FONT + "font-size:17px;font-weight:bold;color:" + INK + ';text-decoration:none;">Open the portal</a></td></tr>');

const step = (n, color, html) => '<tr><td width="30" valign="top" style="padding:7px 0;">' + table("", '<tr><td width="30" height="30" align="center" bgcolor="' + color + '" style="border-radius:15px;' + FONT + "font-size:15px;font-weight:bold;color:" + INK + ';">' + n + "</td></tr>") +
  '</td><td style="padding:9px 0 7px 12px;' + TEXT + 'line-height:1.5;">' + html + "</td></tr>";
const steps = (link) => '<p style="margin:0 0 6px;font-weight:bold;">How to sign in</p>' + table('style="margin:0 0 20px;"',
  step(1, PINK, 'Open <a href="' + esc(link) + '" style="color:' + BERRY + ';font-weight:bold;">' + esc(link.replace(/^https?:\/\//, "")) + "</a>") +
  step(2, LILAC, "Type your student number and PIN") + step(3, PEACH, "Press <b>Sign in</b>"));

const PRIVATE = /^keep your pin private\b[^.!]*[.!]/i;
function paragraph(text, values, first) {
  if (first && !text.includes("\n") && text.length < 60) return '<p style="margin:0 0 14px;font-size:20px;font-weight:bold;">' + fill(text, values) + "</p>";
  const m = text.match(PRIVATE);
  if (m) return table('width="100%" bgcolor="' + PALE + '" style="border-radius:20px;margin:0 0 20px;"', '<tr><td style="padding:16px 20px;' + TEXT + 'font-size:15px;"><b>' + fill(m[0], values) + "</b>" + fill(text.slice(m[0].length), values) + "</td></tr>");
  return '<p style="margin:0 0 20px;">' + fill(text, values) + "</p>";
}

export function designEmail(body, values) {
  const link = String(values.link || "");
  let boxed = false;
  const parts = String(body).replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.replace(/^\n+|\s+$/g, "")).filter((p) => p.trim()).map((p, i) => {
    const facts = p.split("\n").map((line) => line.match(FACT));
    if (boxed || !facts.every(Boolean) || !facts.some((f) => f[2].toLowerCase() === "pin")) return paragraph(p, values, i === 0);
    boxed = true;
    return table('width="100%" bgcolor="' + BERRY + '" style="border-radius:24px;"', '<tr><td height="10"></td></tr>' + facts.filter((f) => f[2].toLowerCase() !== "link").map((f) => fact(f, values)).join("") + '<tr><td height="10"></td></tr>') + button(link) + steps(link);
  });
  const a = (path, name) => '<a href="' + esc(link + path) + '" style="color:' + BERRY + ';">' + name + "</a>";
  const pic = (file, width, alt, style) => '<img src="' + esc(link) + "/email/" + file + '" width="' + width + '" alt="' + alt + '" style="display:block;border:0;' + FONT + "font-weight:bold;color:" + BERRY + ";" + style + '">';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light">' +
    "<style>@media (max-width:620px){.side{padding-left:22px!important;padding-right:22px!important}.page{padding:0!important}.pin{font-size:34px!important;letter-spacing:5px!important}}</style></head>" +
    '<body style="margin:0;background:' + PALE + ';"><div style="display:none;max-height:0;overflow:hidden;">Your student number and PIN are inside. Keep them private.</div>' +
    table('width="100%" bgcolor="' + PALE + '"', '<tr><td class="page" align="center" style="padding:28px 12px;">' +
      table('width="100%" bgcolor="#ffffff" style="max-width:600px;border-radius:28px;overflow:hidden;"',
        '<tr><td bgcolor="' + PINK + '">' + pic("siklab-welcome.png", 600, "Your portal is ready.", "width:100%;height:auto;font-size:28px;") + "</td></tr>" +
        '<tr><td class="side" style="padding:28px 32px 8px;' + TEXT + '">' + parts.join("") + "</td></tr>" +
        '<tr><td class="side" bgcolor="' + PINK + '" style="padding:22px 32px 28px;' + FONT + "font-size:13px;line-height:1.55;color:" + INK + ';">' + pic("cict.png", 96, "BULSU College of Information and Communications Technology", "margin-bottom:12px;") +
        "Run by your instructor. Not an official Bulacan State University website.<br>" + a("/privacy", "Privacy Notice") + " &nbsp;·&nbsp; " + a("/terms", "Terms of Use") + "</td></tr>") + "</td></tr>") + "</body></html>";
}
