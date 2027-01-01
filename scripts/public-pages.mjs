/** Generate only the public documents. Never crawl the app or render signed-in state. */
import { createServer } from "vite";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const site = "https://meetspan.app";
const pages = [
  ["", "MeetSpan · Free meeting polls across time zones", "几时见｜跨时区会议排期与时间投票",
    "Create a free scheduling poll. Share one link and let everyone mark availability in their own time zone. Find a time to meet without signing up.",
    "用几时见免费发起跨时区会议投票。分享一个链接，参与者按当地时间勾选空闲时段，自动找出共同时间，无需注册。"],
  ["Faq", "Meeting poll FAQ · MeetSpan", "跨时区排期常见问题｜几时见",
    "Learn how to create a poll, invite guests, read availability, handle daylight saving time and confirm a meeting.",
    "了解如何发起时间投票、邀请参与者、查看共同空档、处理夏令时和确定会议时间。"],
  ["About", "About MeetSpan", "关于几时见",
    "Why we built a meeting scheduler that shows each person their local time and finds the overlap across time zones.",
    "了解几时见如何让不同城市的参与者按本地时间选择空档，省去手动换算时差的麻烦。"],
  ["Support", "Help and contact · MeetSpan", "使用帮助与联系支持｜几时见",
    "Get help with a scheduling poll, report a bug, share an idea or ask about deleting data from MeetSpan.",
    "遇到会议投票或时区显示问题？查看几时见的反馈、故障报告和数据删除联系渠道。"],
  ["Privacy", "Privacy policy · MeetSpan", "隐私政策｜几时见",
    "Read what MeetSpan stores when you create or join a meeting poll and how to request deletion of your data.",
    "了解在几时见创建或参与会议投票时会保存哪些数据，以及如何申请删除数据。"],
  ["Terms", "Terms of use · MeetSpan", "使用条款｜几时见",
    "Read the terms for using MeetSpan to create, share and respond to scheduling polls.",
    "查看使用几时见创建、分享和参与排期投票的服务条款。"],
];
const urlPath = (name, zh) => (zh ? "/zh/" : "/") + (name ? name.toLowerCase() + "/" : "");
const template = (await readFile("dist/index.html","utf8")).replaceAll('="./','="/');
const css = template.match(/<link rel="stylesheet"[^>]*>/g)?.join("\n");
const icons = template.match(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g)?.join("\n");
assert(css && icons);
// Last substantial edit of the public home copy (a824c6c). A rebuild, new
// asset URL, or an unrelated app release must not advance that date.
// If the rendered copy changes, omit the old date until the edit is dated.
const homeEdited = "2027-01-01T08:31:24Z";
const homeContent = new Map([
  ["/", "bf0e2711ca5e1d41a172ab1d10210f43bc64c9a449d70c004a2809957adb72c9"],
  ["/zh/", "b6d72ad6910b299a128ebada3fec719fc5bf98a69d6926d4f016a747c62a98ce"],
]);
function sitemapEntry(url, route, meta, body) {
  const location = "  <url><loc>"+url+"</loc>";
  if (!homeContent.has(route)) return location+"</url>";
  const main = body.split(/<template |<script>/, 1)[0];
  const digest = createHash("sha256").update(meta).update(main).digest("hex");
  const modified = homeContent.get(route) === digest ? "<lastmod>"+homeEdited+"</lastmod>" : "";
  if (!modified) console.warn("Omitting unverified lastmod for", route, "new copy digest", digest);
  return location+modified+"</url>";
}

const urls = [];
const vite = await createServer({configFile:false, appType:"custom", esbuild:{jsx:"automatic"},
  server:{middlewareMode:true, hmr:false, ws:false, watch:null}, optimizeDeps:{noDiscovery:true}});
try {
  const { t, withLang } = await vite.ssrLoadModule("/src/lib/i18n.ts");
  const brand = (zh) => withLang(zh ? "zh" : "en", () => t("MeetSpan"));
  const appId = site + "/#app";
  const website = {"@type":"WebSite", "@id":site+"/#website", url:site+"/", name:brand(false), alternateName:brand(true)};
  const header = (name, zh) => '<header class="topbar"><a class="brand" href="'+urlPath("",zh)+'"><img class="brand-mark" src="/logo.svg?v=2" width="30" height="30" alt="">'+brand(zh)+'</a>'+
    '<div class="topbar-right"><a class="btn btn-sm" href="'+urlPath(name,!zh)+'">'+(zh?"English":"中文")+'</a></div></header>';
  const footer = (zh) => '<nav class="narrow prose"><p>'+pages.map(([key,en,cn])=>'<a href="'+urlPath(key,zh)+'">'+(key?(zh?cn.split("｜")[0]:en.split(" · ")[0]):brand(zh))+'</a>').join(" · ")+'</p></nav>';
  const { default: LandingCopy, LandingPreview } = await vite.ssrLoadModule("/src/components/LandingCopy.tsx");
  const shell = (name, zh, content) => '<div class="app">'+header(name,zh)+'<main class="content">'+content+footer(zh)+'</main></div>';
  const home = (zh) => {
    const intro = withLang(zh ? "zh" : "en", () =>
      renderToStaticMarkup(createElement(LandingCopy)) + renderToStaticMarkup(createElement(LandingPreview))
    );
    const noScript = zh ? "请启用 JavaScript 以创建排期或回复邀请。" :
      "Enable JavaScript to create a poll or respond to an invitation.";
    return shell("", zh, '<div class="landing"><section class="landing-hero">'+intro+'</section></div>'+
      '<noscript><style>.landing-cta,.hero-pending{display:none}</style><p>'+noScript+'</p></noscript>');
  };
  for (const [name, enTitle, zhTitle, enDesc, zhDesc] of pages) {
    const component = name && (await vite.ssrLoadModule("/src/pages/"+name+".tsx")).default;
    for (const zh of [false,true]) {
      const lang = zh ? "zh-CN" : "en";
      const title = zh ? zhTitle : enTitle;
      const description = zh ? zhDesc : enDesc;
      const route = urlPath(name,zh);
      const url = site + route;
      const schema = {"@context":"https://schema.org","@type":name ? "WebPage":"WebApplication",
        name:name ? title:brand(zh),url,description,inLanguage:lang,isPartOf:website,
        ...(name ? {about:{"@id":appId, name:brand(zh),alternateName:brand(!zh),url:site+urlPath("",zh)}}
          : {"@id":appId,mainEntityOfPage:{"@type":"WebPage","@id":url},
             alternateName:brand(!zh),operatingSystem:"Web",applicationCategory:"BusinessApplication"})};
      const meta = [
        '<title>'+title+'</title>',
        ...(route === "/" ? ['<meta name="shenma-site-verification" content="d57fa4a23c01a99fa967b9665ce8df89_1798772709">'] : []),
        '<meta name="apple-mobile-web-app-title" content="'+brand(zh)+'">',
        '<meta property="og:site_name" content="'+brand(zh)+'">',
        '<meta name="description" content="'+description+'">',
        '<link rel="canonical" href="'+url+'">',
        ...["en","zh-Hans","x-default"].map(l=>'<link rel="alternate" hreflang="'+l+'" href="'+site+urlPath(name,l==="zh-Hans")+'">'),
        '<meta property="og:type" content="website">',
        '<meta property="og:url" content="'+url+'">',
        '<meta property="og:title" content="'+title+'">',
        '<meta property="og:description" content="'+description+'">',
        '<script type="application/ld+json">'+JSON.stringify(schema).replaceAll("<","\\u003c")+'</script>'
      ].join("\n");
      let body;
      if (name) {
        const content = withLang(zh?"zh":"en",()=>renderToStaticMarkup(createElement(StaticRouter,{location:"/"},createElement(component))))
          .replace(/href="\/(faq|support|privacy|terms|about)?"/g,(_,slug)=>'href="'+urlPath(slug,zh)+'"')
          .replace('href="./third-party-notices.txt"','href="/third-party-notices.txt"');
        body = shell(name, zh, content);
      } else {
        // Keep the default language crawlable. Before React starts, use the same
        // language choice as i18n.ts and never flash the home pitch on an invite.
        body = home(zh) + (zh ? "" : '<template id="intro-zh">'+home(true)+'</template>') + `<script>(() => {
          let preferred;
          try { preferred = localStorage.getItem('meetspan.lang'); } catch {}
          const zh = document.documentElement.lang === 'zh-CN' ||
            preferred === 'zh' || (preferred !== 'en' && /^zh/i.test(navigator.language));
          const alternate = document.getElementById('intro-zh');
          if (zh && alternate) {
            document.documentElement.lang = 'zh-CN';
            document.title = JSON.parse(document.getElementById('home-labels').textContent).zh[0];
            document.querySelector('#root .app').replaceWith(alternate.content);
          }
          const main = document.querySelector('#root main');
          if (location.hash.startsWith('#/') && location.hash.length > 2 && !location.hash.startsWith('#/?')) {
            const status = document.createElement('p');
            status.setAttribute('role', 'status');
            status.className = 'muted';
            status.textContent = zh ? '加载中…' : 'Loading…';
            main.replaceChildren(status);
          } else {
            // The interactive footer appears below the time preview and steps.
            main.querySelector('.landing').style.minHeight = '90vh';
          }
        })();</script>`;
      }
      const html = name
        ? '<!doctype html><html lang="'+lang+'"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+icons+meta+css+'</head><body>'+body+'</body></html>'
        : template.replace('<html lang="en">','<html lang="'+lang+'">')
            .replace('</head>',()=>'<script type="application/json" id="home-labels">'+
              JSON.stringify({en:[enTitle,enDesc],zh:[zhTitle,zhDesc]}).replaceAll("<","\\u003c")+'</script></head>')
            .replace(/<title>[\s\S]*?<meta\s+name="description"[^>]*>/,()=>meta)
            .replace('<div id="root"></div>',()=>'<div id="root">'+body+'</div>');
      assert(html.includes('rel="canonical" href="'+url+'"') && html.includes("<h1"));
      if (!name) assert(body.split("<template")[0].includes('<h1 class="display">'+brand(zh)+'</h1>'));
      assert(title.includes(brand(zh)) && !body.split("<template")[0].includes(brand(!zh)));
      assert(!html.includes("#/p/") && !html.includes("#/o/") && !html.includes("localhost"));
      await mkdir("dist"+route,{recursive:true});
      await writeFile("dist"+route+"index.html",html);
      urls.push(sitemapEntry(url, route, meta, body));
    }
  }
} finally {
  await vite.close();
}
await writeFile("dist/robots.txt","User-agent: *\nAllow: /\nSitemap: "+site+"/sitemap.xml\n");
await writeFile("dist/sitemap.xml",'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
  urls.join("\n")+"\n</urlset>\n");
console.log("Generated",urls.length,"public URLs");
