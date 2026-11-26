// 共用的 JSON 回應。給聚會與通知模組用，避免和路由循環引用。
export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' },
});
export const err = (msg, status = 400, extra = {}) => json({ error: { message: msg, ...extra } }, status);
