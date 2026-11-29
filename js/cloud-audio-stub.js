// 這台裝置沒有錄音檔、但後端有（0.30.26）：換手機、清過瀏覽器資料、或用另一個瀏覽器登入時，
// 聚會的綱要與逐字稿會從後端載回來，可是第 2 步要有「錄音」才進得去、才知道逐字稿有幾段。
// 以前只能按「用這段錄音整理」把整個錄音檔下載回來（而且會清掉逐字稿重做）。現在改成：後端記着這場聚會的逐字稿
// 是照哪一個錄音檔、切成哪幾段做的（meeting_work 的 source），這裏就照它補一份「錄音在雲端、這台裝置沒有檔案」的紀錄，
// 和原本那台裝置把本機的原檔清掉之後的狀態一樣。要聽的時候才下載。
// 純函式，不碰儲存；呼叫端決定什麼時候用、用完存檔。

/** 這場聚會的時間區段能不能用：從第 0 段起連續、每段都有長度 */
export function usableSource(source) {
  const chunks = source && Array.isArray(source.chunks) ? source.chunks : null;
  if (!chunks || !chunks.length || chunks.length > 400) return null;
  const out = [];
  for (let k = 0; k < chunks.length; k++) {
    const c = chunks[k];
    if (!c || c.i !== k || !(Number(c.start) >= 0) || !(Number(c.dur) > 0)) return null;
    out.push({ i: k, start: Number(c.start), dur: Number(c.dur), overlap: Number(c.overlap) || 0 });
  }
  return out;
}

/** 後端的檔案清單裏，這份逐字稿對應的錄音檔：source 有指名就用那一個；沒指名而且只有一個錄音檔就用它 */
export function sourceAudioFile(files, source) {
  const audios = (files || []).filter(f => f && f.kind === 'audio' && f.id);
  if (source && source.fileId) return audios.find(f => f.id === source.fileId) || null;
  return audios.length === 1 ? audios[0] : null;
}

/**
 * 補一份「錄音在雲端」的紀錄。p＝聚會（要已經連到後端、而且這台裝置沒有錄音）；files＝後端的檔案清單；source＝後端記的時間區段。
 * 條件不齊（已經有錄音、後端沒有錄音檔、時間區段不連續…）就回 null，什麼都不做。
 */
export function cloudAudioStub(p, files, source, { now = Date.now() } = {}) {
  if (!p || p.audio || !p.serverId || p.sample) return null;
  const chunks = usableSource(source);
  if (!chunks) return null;
  const f = sourceAudioFile(files, source);
  if (!f) return null;
  const size = Number(f.size) || 0;
  const last = chunks[chunks.length - 1];
  const duration = Number(source.duration) > 0 ? Number(source.duration) : (Number(f.duration) > 0 ? Number(f.duration) : last.start + last.dur);
  const name = f.name || '錄音';
  return {
    name, size, duration, mode: 'whole', whole: null, chunks,
    cloud: {
      state: 'done', meetingId: p.serverId, uploadId: f.id, fileId: f.id, partSize: 0,
      size, name, mime: f.mime || '', sent: size, serverSize: size, sha256: f.sha256 || '', error: '', startedAt: now, updatedAt: now,
    },
    serverFileId: f.id, serverSize: size, serverSha256: f.sha256 || '',
    shareConfirmed: true, origShareConfirmed: true,
    cloudSyncToken: [name, size, Math.round(duration)].join('|'),
    cutInfo: [], note: '',
    fromBackend: true,   // 這份紀錄是照後端補的（這台裝置沒有錄音檔）：存稿時不把時間區段再送回後端
  };
}

/** 逐字稿有沒有字（補錄音紀錄之前先看：沒有逐字稿就不必補） */
export function hasAnyStageText(p) {
  const st = p && p.stages;
  return !!(st && Object.values(st).some(a => Array.isArray(a) && a.some(x => x != null && String(x).trim())));
}
