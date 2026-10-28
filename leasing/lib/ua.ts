// 봇·공유 미리보기 요청 구분 (가능한 범위의 추정이며 완전하지 않음)
const PREVIEW = /(facebookexternalhit|facebot|kakaotalk-scrap|kakaostory-og-reader|twitterbot|slackbot|discordbot|telegrambot|whatsapp|linkedinbot|line-poker|naver(bot)?-?blog|daumoa-image|skypeuripreview|pinterest|embedly)/i;
const BOT = /(bot|crawler|spider|crawling|yeti|daumoa|googlebot|bingpreview|headlesschrome|lighthouse|python-requests|curl|wget|httpclient|go-http-client|axios|node-fetch)/i;

export function classifyUA(ua: string | null | undefined): { isBot: boolean; isPreview: boolean } {
  const s = ua ?? '';
  if (!s) return { isBot: true, isPreview: false };
  const isPreview = PREVIEW.test(s);
  return { isPreview, isBot: isPreview || BOT.test(s) };
}
