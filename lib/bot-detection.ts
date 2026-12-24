export type BotCategory =
  | "internal"
  | "ai"
  | "search"
  | "social"
  | "seo"
  | "monitoring"
  | "archive"
  | "tool"
  | "unknown";

export interface BotPattern {
  pattern: RegExp;
  name: string;
  category: BotCategory;
  operator?: string;
}

export const BOT_PATTERNS: BotPattern[] = [
  /**
   * 우리가 우리 사이트를 두드린 것입니다. 손님 숫자에 섞이면 안 됩니다.
   *
   * 점검·배포 확인으로 `curl` 을 쓰면 그대로 봇 기록에 쌓입니다(30일 95건).
   * 그런데 `curl` 이라는 이름만으로는 우리 것과 남의 것을 가를 수 없어, 지난
   * 기록은 `tool` 에 그대로 둡니다. 앞으로 하는 점검은 아래 이름을 달고 보내
   * 저절로 갈리게 합니다 —
   *   curl -A "Woolim-Check/1.0 (+https://www.woolimcompany.kr)" ...
   */
  { pattern: /Woolim-Check/i, name: "Woolim-Check", category: "internal", operator: "울림(자체 점검)" },
  { pattern: /OAI-SearchBot/i, name: "OAI-SearchBot", category: "ai", operator: "OpenAI" },
  { pattern: /ChatGPT-User/i, name: "ChatGPT-User", category: "ai", operator: "OpenAI" },
  { pattern: /GPTBot/i, name: "GPTBot", category: "ai", operator: "OpenAI" },
  { pattern: /Claude-SearchBot/i, name: "Claude-SearchBot", category: "ai", operator: "Anthropic" },
  { pattern: /Claude-User/i, name: "Claude-User", category: "ai", operator: "Anthropic" },
  { pattern: /ClaudeBot|Claude-Web|anthropic-ai/i, name: "ClaudeBot", category: "ai", operator: "Anthropic" },
  { pattern: /Google-Extended|GoogleOther/i, name: "Google-Extended", category: "ai", operator: "Google" },
  { pattern: /Perplexity-User/i, name: "Perplexity-User", category: "ai", operator: "Perplexity" },
  { pattern: /PerplexityBot/i, name: "PerplexityBot", category: "ai", operator: "Perplexity" },
  { pattern: /Applebot-Extended/i, name: "Applebot-Extended", category: "ai", operator: "Apple" },
  { pattern: /CCBot/i, name: "CCBot", category: "ai", operator: "Common Crawl" },
  { pattern: /Amazonbot/i, name: "Amazonbot", category: "ai", operator: "Amazon" },
  { pattern: /Bytespider/i, name: "Bytespider", category: "ai", operator: "ByteDance" },
  { pattern: /meta-externalagent|Meta-ExternalFetcher|FacebookBot/i, name: "Meta AI", category: "ai", operator: "Meta" },
  { pattern: /cohere-ai|cohere-training-data-crawler/i, name: "cohere-ai", category: "ai", operator: "Cohere" },
  { pattern: /MistralAI-User/i, name: "MistralAI-User", category: "ai", operator: "Mistral" },
  { pattern: /DeepSeek/i, name: "DeepSeekBot", category: "ai", operator: "DeepSeek" },
  { pattern: /YouBot/i, name: "YouBot", category: "ai", operator: "You.com" },
  { pattern: /DuckAssistBot/i, name: "DuckAssistBot", category: "ai", operator: "DuckDuckGo" },
  /**
   * 아래 AI 봇들은 2026-12-25 에 로닛 목록(`frontend/lib/bot-detection.ts`)에서 가져왔습니다.
   * 울림 기록에는 아직 안 온 이름도 있지만, 없으면 오는 날 `unknown-bot` 한 덩어리로
   * 새기 때문에 미리 깔아 둡니다. 로닛에서 이미 실제로 받아 본 이름들입니다.
   */
  { pattern: /Google-CloudVertexBot/i, name: "Google-CloudVertexBot", category: "ai", operator: "Google" },
  { pattern: /Meta-ExternalFetcher/i, name: "Meta-ExternalFetcher", category: "ai", operator: "Meta" },
  { pattern: /xAI-SearchBot/i, name: "xAI-SearchBot", category: "ai", operator: "xAI" },
  { pattern: /GrokBot/i, name: "GrokBot", category: "ai", operator: "xAI" },
  { pattern: /MoonshotBot/i, name: "MoonshotBot", category: "ai", operator: "Moonshot AI" },
  { pattern: /Kimi-SearchBot/i, name: "Kimi-SearchBot", category: "ai", operator: "Moonshot AI" },
  { pattern: /KimiBot/i, name: "KimiBot", category: "ai", operator: "Moonshot AI" },
  { pattern: /ChatGLM-Spider/i, name: "ChatGLM-Spider", category: "ai", operator: "Zhipu AI" },
  { pattern: /YiBot/i, name: "YiBot", category: "ai", operator: "01.AI" },
  { pattern: /PanguBot/i, name: "PanguBot", category: "ai", operator: "Huawei Cloud" },
  { pattern: /AI2Bot/i, name: "AI2Bot", category: "ai", operator: "Allen AI" },
  { pattern: /Diffbot/i, name: "Diffbot", category: "ai", operator: "Diffbot" },
  { pattern: /Timpibot/i, name: "Timpibot", category: "ai", operator: "Timpi" },
  { pattern: /omgili|omgilibot/i, name: "Omgilibot", category: "ai", operator: "Webz.io" },
  { pattern: /ImagesiftBot/i, name: "ImagesiftBot", category: "ai", operator: "Hive" },
  { pattern: /ElevenlabsCrawler/i, name: "ElevenlabsCrawler", category: "ai", operator: "ElevenLabs" },
  { pattern: /ClueWeb-Crawler/i, name: "ClueWeb-Crawler", category: "ai", operator: "CMU" },
  { pattern: /RiverBot/i, name: "RiverBot", category: "ai", operator: "River AI" },
  { pattern: /KeenableBot/i, name: "KeenableBot", category: "ai", operator: "Keenable" },
  { pattern: /SofyaBot/i, name: "SofyaBot", category: "ai", operator: "Sofya" },
  { pattern: /Yeti/i, name: "Yeti", category: "search", operator: "Naver" },
  { pattern: /Daumoa/i, name: "Daumoa", category: "search", operator: "Daum/Kakao" },
  { pattern: /Googlebot-Image/i, name: "Googlebot-Image", category: "search", operator: "Google" },
  { pattern: /Googlebot-News/i, name: "Googlebot-News", category: "search", operator: "Google" },
  { pattern: /Googlebot-Video/i, name: "Googlebot-Video", category: "search", operator: "Google" },
  { pattern: /Googlebot|Google-InspectionTool|AdsBot-Google/i, name: "Googlebot", category: "search", operator: "Google" },
  { pattern: /bingbot|BingPreview|adidxbot/i, name: "bingbot", category: "search", operator: "Microsoft" },
  { pattern: /YandexBot|YandexImages/i, name: "YandexBot", category: "search", operator: "Yandex" },
  { pattern: /Baiduspider/i, name: "Baiduspider", category: "search", operator: "Baidu" },
  { pattern: /DuckDuckBot|DuckDuckGo-Favicons-Bot/i, name: "DuckDuckBot", category: "search", operator: "DuckDuckGo" },
  { pattern: /Applebot/i, name: "Applebot", category: "search", operator: "Apple" },
  { pattern: /kakaotalk-scrap/i, name: "kakaotalk-scrap", category: "social", operator: "Kakao" },
  { pattern: /facebookexternalhit|Facebot/i, name: "Facebook preview", category: "social", operator: "Meta" },
  { pattern: /Twitterbot/i, name: "Twitterbot", category: "social", operator: "X" },
  { pattern: /LinkedInBot/i, name: "LinkedInBot", category: "social", operator: "LinkedIn" },
  { pattern: /Slackbot|Discordbot|TelegramBot|WhatsApp/i, name: "Messenger preview", category: "social", operator: "Messenger" },
  /**
   * 아래는 2026-11-24에 운영 기록(30일 4,410건)의 user-agent 를 전수로 읽어 이름을
   * 붙인 것들입니다. 그 전에는 전부 `unknown-bot` 한 덩어리(314건)로 쌓여, 누가
   * 오는지 볼 수 없었습니다.
   *
   * 분류는 **봇이 자기 user-agent 와 그 안의 주소에서 스스로 밝힌 것만** 따랐습니다.
   * 용도를 확인할 수 없는 것은 이름만 붙이고 `unknown` 으로 남겨 둡니다. 모르는 것을
   * ai 로 올리면 「AI가 우리를 읽었다」는 숫자가 부풀기 때문입니다.
   */
  // ExaSearchBot 117건 / ExaUser 26건, 마지막 2026-11-23. crawler.exa.ai — Exa 는 AI 검색 서비스.
  { pattern: /ExaSearchBot/i, name: "ExaSearchBot", category: "ai", operator: "Exa" },
  // ⚠️ ExaUser-Images 가 ExaUser 보다 **먼저** 와야 합니다. `detectBot` 은 먼저 맞는 것을
  //    쓰는데, /ExaUser/i 는 "ExaUser-Images" 도 잡습니다. 순서를 바꾸면 이미지 가져간 것이
  //    ExaUser 로 접혀 **인용 수가 조용히 부풉니다**(ExaUser 는 인용 봇, 이것은 아님).
  //    Exa 공식 문서(exauser.crawler.exa.ai, 2026-11-02): "Images are fetched as ExaUser-Images."
  //    2026-12-07 로닛 로그 전수에 아직 0건이지만, 오면 섞이므로 미리 갈라 둡니다.
  { pattern: /ExaUser-Images/i, name: "ExaUser-Images", category: "ai", operator: "Exa" },
  { pattern: /ExaUser/i, name: "ExaUser", category: "ai", operator: "Exa" },
  // 5건, 마지막 2026-10-26. reflection.ai/bot. 로닛도 같은 봇을 Reflection AI 로 분류했습니다.
  { pattern: /Reflectionbot/i, name: "Reflectionbot", category: "ai", operator: "Reflection AI" },
  // 59건, 마지막 2026-11-11. seranking.com/backlinks-crawler — 백링크 수집.
  { pattern: /SERankingBacklinksBot/i, name: "SERankingBacklinksBot", category: "seo", operator: "SE Ranking" },
  /**
   * 37건, 마지막 2026-11-21. 이름은 "webindexer" 이고 스스로 밝힌 주소는 Meta 의
   * 공유 크롤러 문서입니다. 생성형 AI 노출용이 아니라 색인·공유 미리보기 쪽이라
   * `ai` 가 아닌 `search` 로 둡니다. 로닛도 2026-11-23에 같은 이유로 이 봇을
   * 인용 집계에서 뺐습니다. 기존 "Meta AI"(meta-externalagent) 와 다른 봇입니다.
   */
  { pattern: /meta-webindexer/i, name: "meta-webindexer", category: "search", operator: "Meta" },
  // 15건, 마지막 2026-10-28. webmaster.petalsearch.com — 화웨이 Petal 검색.
  { pattern: /PetalBot/i, name: "PetalBot", category: "search", operator: "Huawei" },
  // 2건, 마지막 2026-11-07. cs.kakao.com 안내 문서를 달고 옵니다.
  { pattern: /KakaoBot/i, name: "KakaoBot", category: "search", operator: "Kakao" },
  // 3건, 마지막 2026-11-13. 자산 목록 조사(위협 인텔리전스 업체).
  { pattern: /RecordedFuture/i, name: "RecordedFuture Crawler", category: "monitoring", operator: "Recorded Future" },
  // 5건, 마지막 2026-10-30. user-agent 에 "purpose=AI agent directory" 라고 적고 옵니다.
  { pattern: /AgentTrustBot/i, name: "AgentTrustBot", category: "tool", operator: "agenttru.st" },
  // 2건, 마지막 2026-11-11. user-agent 에 "ads.txt survey" 라고 적고 옵니다.
  { pattern: /domains-crawler/i, name: "domains-crawler", category: "tool", operator: "미확인(ads.txt 조사)" },
  // 1건, 마지막 2026-11-23. 스스로 "BusinessContactFinder" — 업체 연락처 수집.
  { pattern: /OpenX-BusinessContactFinder/i, name: "OpenX-BusinessContactFinder", category: "tool", operator: "미확인(연락처 수집)" },
  /**
   * 2026-12-25 운영 기록 30일(6,388건)의 user-agent 를 전수로 읽어 더한 것들입니다.
   * 그 전에는 3,381건(52.9%)이 `unknown-bot` 과 「자동화 도구」 두 덩어리에 묶여
   * 누가 오는지 볼 수 없었습니다.
   *
   * 분류는 여기서도 **봇이 user-agent 와 그 안의 주소에서 스스로 밝힌 것만** 따릅니다.
   */
  // 536건(3.0~3.3 판 합계). lead-finder.fitsoft.kr — 영업 연락처 수집.
  { pattern: /LeadFinderBot/i, name: "LeadFinderBot", category: "seo", operator: "FitSoft(영업 리드 수집)" },
  // 4건. 스스로 "BizDirect" — 업체 정보 수집.
  { pattern: /BizDirectBot/i, name: "BizDirectBot", category: "seo", operator: "미확인(업체 정보 수집)" },
  // 4건. techleads.fyi/bot — 영업 리드 수집.
  { pattern: /TechLeadsBot/i, name: "TechLeadsBot", category: "seo", operator: "TechLeads(영업 리드 수집)" },
  // 3건. domainsbot.com/network-crawler-pandalytics — 도메인 조사.
  { pattern: /Pandalytics/i, name: "Pandalytics", category: "seo", operator: "DomainsBot" },
  // 3건. trustedbypeople.com/bot — 업체 평판 수집.
  { pattern: /TrustedByPeople/i, name: "TrustedByPeople Bot", category: "seo", operator: "TrustedByPeople" },
  // 52건. 안내가 연락처 이메일뿐이라 용도는 모릅니다. 이름만 떼어 둡니다.
  { pattern: /dulenobot/i, name: "dulenobot", category: "unknown" },
  /**
   * 6건. 이름에 "AzureAI" 가 들어가지만 Microsoft 공식 크롤러 목록에 없는 이름입니다.
   * 이름만 보고 `ai` 로 올리면 「AI가 우리를 읽었다」가 부풀어, `unknown` 으로 둡니다.
   */
  { pattern: /AzureAI-SearchBot/i, name: "AzureAI-SearchBot", category: "unknown" },
  /**
   * 아래 셋은 이름만 확인했고 용도를 밝히지 않았습니다. 그래서 `unknown` 그대로 둡니다.
   * 이름이 붙은 것만으로도 "기타 봇 한 덩어리"에서 떼어 낼 수 있습니다.
   */
  { pattern: /ShapBot/i, name: "ShapBot", category: "unknown" },           // 26건, IP 8개, 마지막 2026-11-18
  { pattern: /webXtrendBot/i, name: "webXtrendBot", category: "unknown" }, // 3건, 마지막 2026-11-20
  { pattern: /wpbot\//i, name: "wpbot", category: "unknown" },             // 2건, 마지막 2026-11-13. 안내 주소가 구글 폼
  { pattern: /AhrefsBot/i, name: "AhrefsBot", category: "seo", operator: "Ahrefs" },
  { pattern: /SemrushBot/i, name: "SemrushBot", category: "seo", operator: "Semrush" },
  { pattern: /MJ12bot|DotBot|BLEXBot|DataForSeoBot/i, name: "SEO crawler", category: "seo", operator: "SEO tool" },
  { pattern: /UptimeRobot|Pingdom|StatusCake|Site24x7/i, name: "Uptime monitor", category: "monitoring", operator: "Monitoring" },
  { pattern: /Chrome-Lighthouse|Lighthouse|WebPageTest|GTmetrix/i, name: "Performance monitor", category: "monitoring", operator: "Performance" },
  { pattern: /vercel-screenshot|vercel-favicon/i, name: "VercelBot", category: "monitoring", operator: "Vercel" },
  { pattern: /ia_archiver|archive\.org_bot/i, name: "Internet Archive", category: "archive", operator: "Internet Archive" },
  { pattern: /python-requests|Python-urllib|aiohttp/i, name: "python-http", category: "tool", operator: "Python" },
  { pattern: /Go-http-client/i, name: "Go-http-client", category: "tool", operator: "Go" },
  /**
   * 예전에는 이 넷이 「Automated tool」 한 이름으로 묶여 있었습니다. 2026-12-25 기준
   * 30일 2,389건(37.4%)이 이 한 칸에 들어가 있어, 그중 2,273건이 HeadlessChrome
   * 한 종류라는 것도 화면에서는 보이지 않았습니다. 로닛처럼 따로 셉니다.
   */
  { pattern: /HeadlessChrome|PhantomJS/i, name: "HeadlessChrome", category: "tool", operator: "Headless" },
  { pattern: /Scrapy/i, name: "Scrapy", category: "tool", operator: "Scrapy" },
  { pattern: /Wget/i, name: "Wget", category: "tool", operator: "Wget" },
  { pattern: /\bJava\/|Apache-HttpClient/i, name: "java-http", category: "tool", operator: "Java" },
  { pattern: /axios|node-fetch|got \(/i, name: "node-http", category: "tool", operator: "Node" },
  { pattern: /curl\//i, name: "curl", category: "tool", operator: "curl" },
];

const GENERIC_BOT_RE = /bot|crawler|spider|scraper|crawling/i;

export function detectBot(userAgent: string | null | undefined): BotPattern | null {
  if (!userAgent) return null;
  for (const entry of BOT_PATTERNS) {
    if (entry.pattern.test(userAgent)) return entry;
  }
  if (GENERIC_BOT_RE.test(userAgent)) {
    return { pattern: GENERIC_BOT_RE, name: "unknown-bot", category: "unknown" };
  }
  return null;
}

export const BOT_CATEGORY_LABEL: Record<BotCategory, string> = {
  internal: "우리 점검",
  ai: "AI/LLM",
  search: "검색엔진",
  social: "소셜 미리보기",
  seo: "SEO 도구",
  monitoring: "모니터링",
  archive: "아카이빙",
  tool: "자동화 도구",
  unknown: "기타 봇",
};
