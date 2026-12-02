// 官方會議記錄範本（種子）。前台與後端共用這一份：後端第一次被查範本時寫進 D1，前台沒登入時也能先選。
// 內容依 v0.9.0 從「台灣福音工作照顧者交通」2026 年多份實例歸納的規則（js/prompts.js 的 P.minutes）。
// 改了內容就把 rev 加一，後端會把官方範本更新成新的一版（舊版留在 minute_template_revs）。

export const GENERIC_TEMPLATE_ID = '';           // 「通用交通會議」：不套範本，提示與 0.30.36 完全一樣
export const GENERIC_TEMPLATE_NAME = '通用交通會議';

export const OFFICIAL_SEEDS = [
  {
    id: 'tpl-official-tw-caregiver',
    rev: 2,   // 0.37.0：結尾一律寫「發佈」；種子改版讓線上沒被管理者改過的官方範本跟着更新
    name: '台灣福音工作照顧者交通',
    category: '照顧者交通',
    description: '依 2026 年照顧者交通記錄歸納：壹、一、1.、a. 階層，【決議】【待辦】，重要弟兄的長篇交通完整記錄，最後附待辦事項總表、重要日程、下次會議、數字摘要。',
    body: {
      schema: 1,
      titlePattern: '{date}{name}紀要',
      header: [
        { key: 'date', label: '日期' },
        { key: 'time', label: '時間', hint: '例：09:30～12:30' },
        { key: 'place', label: '地點', hint: '例：中調、信基大樓五樓' },
        { key: 'chair', label: '主席' },
        { key: 'recorder', label: '記錄', hint: '例：○○大區 ○○○' },
        { key: 'attend', label: '出席' },
        { key: 'absent', label: '請假' },
      ],
      standingSections: ['訓練中心', '壯年班', '感恩節特會豫備', '2027 國際華語特會豫備', '其他'],
      longFellowship: true,
      recordPersonal: true,
      mustCapture: ['人數', '統計', '金額', '預算', '日期', '時間', '地點', '人名', '職分', '截止期限', '負責人', '檔案或附件名稱', '決定的事', '交辦的事', '人事異動', '請假與健康情形', '提醒事項（含「請勿外傳」之類）'],
      glossary: ['高峰（非高鋒）', '生養教建（非生養教健）', '秋季班（非秋李班）', '豫備', '裏', '祂', '甚麼', '召會', '晨興聖言', '禱研背講', '神命定之路', '一年七次', '半年度訓練', '全時間訓練', '壯年班', '得榮少年（得少）', '福音開展', '錄影訓練', 'LMA', 'ITERO', 'PSRP（禱研背講）'],
      numberStyle: '人數、金額用阿拉伯數字（例：725 位、25 萬美金、11,500 元）；日期用 12/8（二）；時間用 09:30、14:00～15:30。',
      appendices: ['待辦事項總表', '重要日程', '下次會議', '數字摘要'],
      footer: '記錄整理：AI 依錄音逐字稿整理，請記錄弟兄核對後發佈。',
      roster: [],
      learnedRules: [],
      extraRules: '',
    },
  },
];
