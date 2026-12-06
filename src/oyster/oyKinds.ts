/**
 * 蚵仔圖鑑：蚵仔本身的品種（外形、顏色、大小、狀態、表情、個性）。
 * 硬規則：
 * - 只能在陣列「最末」追加；存檔用 id，禁止插入／刪除／重排／改 id。
 * - 殼裡找到的東西屬於奇物（shop/oddities.ts），這裡不放；名稱不可和奇物重複。
 * - 說明（desc）只寫外觀和個性，不寫在哪裡、什麼時候、怎麼拿到（同 FISH_DESC 規則）。
 * 機率：w 是萬分比權重（全部加起來約 10000）；稀有度 tier：0 普通、1 少見、2 稀有、3 傳說。
 */

export type OyCond = 'day' | 'night' | 'tide';
export type OyShape = 'oval' | 'thin' | 'round' | 'heart' | 'taiwan' | 'square' | 'flipflop' | 'long';
export type OyFace =
  | 'none' | 'crooked' | 'frownLines' | 'eyeRoll' | 'sleepy' | 'grumpy' | 'smile' | 'surprised'
  | 'browRaise' | 'shy' | 'stern' | 'dizzy' | 'proud' | 'meh';
export type OyMat = 'std' | 'shiny' | 'glass' | 'neon';
export type OyKind = {
  id: string;
  name: string;
  tier: 0 | 1 | 2 | 3;
  /** 萬分比權重 */
  w: number;
  /** 圖鑑說明（不寫取得方式） */
  desc: string;
  /** 開到時的一句反應（彈窗） */
  line: string;
  /** 出現條件；沒寫＝哪裡都可能 */
  cond?: OyCond;
  /** 剝進碗算哪種食材（蚵仔煎） */
  food: 'oyster' | 'bigoy' | 'rockoy';
  /** 重量範圍（克） */
  g: [number, number];
  /** 3D 模型 */
  model: OyModelSpec;
};
export type OyModelSpec = {
  shape: OyShape;
  /** 殼色：淺色、深色（生長紋）、殼緣 */
  col: [number, number, number];
  face?: OyFace;
  mat?: OyMat;
  /** 額外特徵 */
  feat?: ('barnacles' | 'hat' | 'beard' | 'crown' | 'double' | 'fatMeat' | 'standing' | 'open' | 'strap' | 'sand' | 'rock' | 'neonStripes' | 'blush' | 'moonRim' | 'bigRings')[];
  /** 生長紋圈數、放射肋數、殼緣波浪 */
  rings?: number; ribs?: number; frill?: number;
  /** 殼高（厚度）倍率 */
  puff?: number;
  /** 臉盆裡的大小倍率（相對一般蚵） */
  basin?: number;
  /** 圖鑑檢視時的大小（1＝填滿畫面；小蚵小小一顆） */
  view?: number;
  seed: number;
};

const SH = 0xd8d2c4, SD = 0x6f6458, SR = 0xf2ede2;

export const OY_KINDS: readonly OyKind[] = [
  // ---------- 普通（tier 0） ----------
  { id: 'plain', name: '一般蚵仔', tier: 0, w: 2500, food: 'oyster', g: [12, 30],
    desc: '最標準的一顆，標準到沒有任何故事。牠自己也很習慣了。', line: '很普通。普通也是一種福氣。',
    model: { shape: 'oval', col: [SH, SD, SR], seed: 1 } },
  { id: 'skinny', name: '瘦巴巴的蚵', tier: 0, w: 1600, food: 'oyster', g: [6, 14],
    desc: '肉少到殼在懷疑人生，肉在懷疑殼。', line: '要不要先請牠吃頓飯？',
    model: { shape: 'thin', col: [0xcfc8b8, 0x75695c, 0xeee8dc], face: 'meh', puff: 0.55, seed: 2 } },
  { id: 'crooked', name: '歪嘴蚵', tier: 0, w: 1000, food: 'oyster', g: [10, 26],
    desc: '殼縫開得不太對稱，像冷笑話講到一半。', line: '那個笑話後半段呢？',
    model: { shape: 'oval', col: [0xd2cab8, 0x6a5e50, 0xece6da], face: 'crooked', frill: 1.4, seed: 3 } },
  { id: 'chubby', name: '圓滾滾的蚵', tier: 0, w: 800, food: 'oyster', g: [18, 36],
    desc: '圓得很有個性，放哪都想滾走，好像急著去別的地方。', line: '抓好，牠要滾走了。',
    model: { shape: 'round', col: [0xdcd4c2, 0x7a6e60, 0xf4efe4], puff: 1.6, seed: 4 } },
  { id: 'darkface', name: '黑臉蚵', tier: 0, w: 700, food: 'oyster', g: [12, 28],
    desc: '殼一臉黑線。不是生氣，是天生的，但看起來真的很不爽。', line: '牠沒生氣。大概啦。',
    model: { shape: 'oval', col: [0x5a554e, 0x2a2622, 0x8a847a], face: 'frownLines', seed: 5 } },
  { id: 'eyeroll', name: '白眼蚵', tier: 0, w: 600, food: 'oyster', g: [12, 28],
    desc: '殼上兩塊白斑，永遠在對你翻白眼。', line: '你剛剛被一顆蚵翻白眼了。',
    model: { shape: 'oval', col: [0xc8c0b0, 0x62584c, 0xe6e0d4], face: 'eyeRoll', seed: 6 } },
  { id: 'flipflop', name: '夾腳拖蚵', tier: 0, w: 500, food: 'oyster', g: [14, 30],
    desc: '又扁又長，整顆就是一隻夾腳拖，而且只有一隻。', line: '另一隻在哪裡？',
    model: { shape: 'flipflop', col: [0xd0c8b6, 0x6c6052, 0xeae4d8], feat: ['strap'], puff: 0.5, seed: 7 } },
  { id: 'barnacle', name: '藤壺社區蚵', tier: 0, w: 400, food: 'oyster', g: [16, 34],
    desc: '殼上住滿藤壺，鄰居太多，感覺天天在開管委會。', line: '這顆的鄰居比你還多。',
    model: { shape: 'oval', col: [0xcac2b0, 0x6a5e50, 0xe4ded0], feat: ['barnacles'], seed: 8 } },
  { id: 'sleepy', name: '睡不飽的蚵', tier: 0, w: 300, food: 'oyster', g: [10, 26],
    desc: '殼只開一條縫，一副還想再睡五分鐘。', line: '噓，牠還在睡。',
    model: { shape: 'oval', col: [0xd4ccbc, 0x72665a, 0xeee8dc], face: 'sleepy', seed: 9 } },
  { id: 'sandy', name: '沙沙的蚵', tier: 0, w: 200, food: 'oyster', g: [12, 28],
    desc: '全身是沙，好像剛在沙堆裡打完滾，還一臉滿足。', line: '咬下去前請先洗乾淨。',
    model: { shape: 'oval', col: [0xd8c49a, 0x8a7350, 0xeedcb4], feat: ['sand'], seed: 10 } },
  // ---------- 少見（tier 1） ----------
  { id: 'big', name: '大蚵', tier: 1, w: 300, food: 'bigoy', g: [40, 80],
    desc: '比一般的大一圈，自己也知道，走路有風。', line: '這顆很大，牠自己也知道。',
    model: { shape: 'oval', col: [0xd6cba8, 0x74664c, 0xf0e6c8], puff: 1.2, basin: 1.35, feat: ['bigRings'], seed: 11 } },
  { id: 'mini', name: '超迷你蚵', tier: 1, w: 200, food: 'oyster', g: [2, 5],
    desc: '小到要瞇眼確認真的是蚵。個子小，脾氣大。', line: '個子小，脾氣大。',
    model: { shape: 'oval', col: [0xdcd4c4, 0x786c5e, 0xf4eee4], face: 'grumpy', basin: 0.55, view: 0.5, seed: 12 } },
  { id: 'heart', name: '愛心蚵', tier: 1, w: 150, food: 'oyster', g: [14, 30],
    desc: '殼長成愛心形。全場最會做公關的一顆，還是被剝了。', line: '牠用整顆殼在說愛你。',
    model: { shape: 'heart', col: [0xe8c8c4, 0x9a6460, 0xf8e6e2], feat: ['blush'], face: 'smile', seed: 13 } },
  { id: 'grumpy', name: '臭臉蚵', tier: 1, w: 120, food: 'oyster', g: [12, 30],
    desc: '殼紋剛好是下垂的嘴角，被你拿起來的那一刻就不開心。', line: '牠現在很不開心，因為你。',
    model: { shape: 'oval', col: [0xbab2a2, 0x5a5046, 0xdad4c8], face: 'grumpy', seed: 14 } },
  { id: 'smiley', name: '笑嘻嘻的蚵', tier: 1, w: 100, food: 'oyster', g: [12, 30],
    desc: '殼紋像笑臉，笑得非常誠懇，讓人下刀有點罪惡感。但還是會下。', line: '牠對你笑。你下得了手嗎？',
    model: { shape: 'oval', col: [0xe2d8be, 0x7e6e52, 0xf6eed8], face: 'smile', seed: 15 } },
  { id: 'square', name: '方塊蚵', tier: 1, w: 80, food: 'oyster', g: [16, 32],
    desc: '方方正正，像被誰偷偷用模具壓過。', line: '這顆可以拿去疊積木。',
    model: { shape: 'square', col: [0xd0cab8, 0x6a6052, 0xebe6da], ribs: 0, seed: 16 } },
  { id: 'sunburnt', name: '曬傷蚵', tier: 1, w: 60, food: 'oyster', cond: 'day', g: [12, 28],
    desc: '殼烤得脆脆的，一副被生活曬傷的樣子。', line: '幫牠擦點防曬吧。',
    model: { shape: 'oval', col: [0xd89a62, 0x7a3c1e, 0xf0c08a], face: 'meh', seed: 17 } },
  { id: 'surprised', name: '嚇一跳的蚵', tier: 1, w: 40, food: 'oyster', g: [12, 28],
    desc: '殼縫張成圓圓的 O，像剛聽到蚵仔煎又漲價。', line: '牠比你還驚訝。',
    model: { shape: 'round', col: [0xd6cebe, 0x6e6254, 0xf0eadc], face: 'surprised', seed: 18 } },
  { id: 'standing', name: '立正蚵', tier: 1, w: 30, food: 'oyster', g: [14, 30],
    desc: '別的蚵都躺著，只有牠站得直挺挺，不知道在堅持什麼。', line: '稍息。牠不要。',
    model: { shape: 'long', col: [0xd2cab8, 0x665a4c, 0xece6da], feat: ['standing'], face: 'proud', seed: 19 } },
  { id: 'hat', name: '戴帽蚵', tier: 1, w: 20, food: 'oyster', g: [14, 30],
    desc: '頭上剛好黏著一小片藤壺，像一頂帽子，走在流行尖端。', line: '今天的穿搭重點是帽子。',
    model: { shape: 'oval', col: [0xd4ccba, 0x6c6052, 0xeee8dc], feat: ['hat'], face: 'proud', seed: 20 } },
  // ---------- 稀有（tier 2） ----------
  { id: 'stone', name: '石蚵', tier: 2, w: 60, food: 'rockoy', g: [20, 45],
    desc: '殼厚得像石頭，而且牠本人也這麼認為。', line: '你剛剛撬開了一顆石頭。好像。',
    model: { shape: 'oval', col: [0x8f8a7e, 0x4a463e, 0xaaa496], feat: ['rock'], ribs: 0, puff: 1.5, seed: 21 } },
  { id: 'taiwan', name: '台灣蚵', tier: 2, w: 45, food: 'oyster', g: [18, 36],
    desc: '殼的輪廓是一座小小的台灣，連花東的弧度都對。看起來很有國際觀。', line: '你剛剛剝開了一座寶島。',
    model: { shape: 'taiwan', col: [0xb8c8a0, 0x4e6a3e, 0xdce8c8], ribs: 0, seed: 22 } },
  { id: 'brow', name: '挑眉蚵', tier: 2, w: 40, food: 'oyster', g: [14, 30],
    desc: '殼紋是兩條粗眉毛，表情像在問：你剛剛是不是偷看我？', line: '牠挑眉看你。你先移開視線了。',
    model: { shape: 'oval', col: [0xd0c6b2, 0x62564a, 0xeae2d4], face: 'browRaise', seed: 23 } },
  { id: 'fat', name: '胖到擠出殼的蚵', tier: 2, w: 32, food: 'oyster', g: [36, 70],
    desc: '肉多到殼蓋不起來，像穿了太小件的衣服。', line: '殼：我盡力了。',
    model: { shape: 'round', col: [0xd8d0be, 0x74685a, 0xf2ece0], feat: ['fatMeat'], puff: 1.3, basin: 1.2, seed: 24 } },
  { id: 'moon', name: '月亮蚵', tier: 2, w: 28, food: 'oyster', g: [16, 32],
    desc: '圓得像滿月，殼上有一圈淡淡的亮。很適合拍照，不適合解釋。', line: '今晚的月亮在你手上。',
    model: { shape: 'round', col: [0xf4ecd0, 0xc8b888, 0xfffaea], feat: ['moonRim'], ribs: 0, rings: 3, seed: 25 } },
  { id: 'elder', name: '老前輩蚵', tier: 2, w: 24, food: 'oyster', g: [24, 48],
    desc: '殼邊掛著一圈海草，像一把鬍子，一臉資深，一看就是這一帶的老大哥。', line: '前輩好。請多指教。',
    model: { shape: 'oval', col: [0xa8a090, 0x4e463c, 0xc8c0b0], feat: ['beard', 'barnacles'], face: 'stern', rings: 9, seed: 26 } },
  { id: 'double', name: '雙層樓蚵', tier: 2, w: 20, food: 'oyster', g: [26, 50],
    desc: '兩顆殼疊在一起長，像一棟小套房，上下樓鄰居互相不太說話。', line: '樓上樓下，各過各的。',
    model: { shape: 'oval', col: [0xd2cab6, 0x6a5e50, 0xece6d8], feat: ['double'], seed: 27 } },
  { id: 'seasick', name: '暈船蚵', tier: 2, w: 16, food: 'oyster', cond: 'tide', g: [12, 28],
    desc: '殼泛著淡淡的綠，表情寫著：我現在什麼都不想說。', line: '讓牠靜一靜。',
    model: { shape: 'oval', col: [0xbcd2b0, 0x5a7650, 0xdcecd0], face: 'dizzy', seed: 28 } },
  { id: 'shy', name: '害羞蚵', tier: 2, w: 15, food: 'oyster', g: [12, 28],
    desc: '一碰就把殼蓋緊，社交恐懼的代表。', line: '不要一直看牠，牠會害羞。',
    model: { shape: 'oval', col: [0xe4d2ca, 0x8a645a, 0xf6e8e2], face: 'shy', feat: ['blush'], seed: 29 } },
  { id: 'shiny', name: '反光蚵', tier: 2, w: 10, food: 'oyster', g: [14, 30],
    desc: '殼亮到會反光，讓人懷疑牠昨天有保養。', line: '亮到你看見自己的臉。',
    model: { shape: 'oval', col: [0xe8e4ea, 0x8a8494, 0xffffff], mat: 'shiny', seed: 30 } },
  // ---------- 傳說（tier 3） ----------
  { id: 'king', name: '蚵仔王', tier: 3, w: 12, food: 'oyster', g: [40, 90],
    desc: '殼緣一圈鋸齒像皇冠。牠覺得自己是王，剝的人覺得牠是蚵。', line: '牠很有自信，你要不要先道歉？',
    model: { shape: 'oval', col: [0xd8c088, 0x7a5a28, 0xf4e2b0], feat: ['crown'], face: 'proud', puff: 1.2, basin: 1.15, seed: 31 } },
  { id: 'judge', name: '空殼審判官', tier: 3, w: 10, food: 'oyster', g: [8, 18],
    desc: '整顆是空的，但殼上的表情在說：看什麼看？有話直說。', line: '這顆是空的，而且牠在看你。',
    model: { shape: 'oval', col: [0xc4bcae, 0x544a40, 0xe2dcd0], feat: ['open'], face: 'stern', seed: 32 } },
  { id: 'basin', name: '大如臉盆的蚵', tier: 3, w: 8, food: 'bigoy', g: [1800, 3500],
    desc: '比臉盆還大，碗完全放不下。阿婆說先拍照，再想怎麼剝。', line: '先拍照，再想怎麼剝。',
    model: { shape: 'oval', col: [0xccc2aa, 0x605442, 0xe8e0cc], feat: ['bigRings', 'barnacles'], rings: 12, puff: 1.3, basin: 1.75, seed: 33 } },
  { id: 'sesame', name: '比芝麻還小的蚵', tier: 3, w: 6, food: 'oyster', g: [0.2, 0.6],
    desc: '小到要拿放大鏡找殼縫。也有可能只是一顆很有志氣的沙。', line: '你確定這不是一粒沙？',
    model: { shape: 'oval', col: [0xdcd4c4, 0x786c5e, 0xf4eee4], face: 'proud', basin: 0.35, view: 0.24, seed: 34 } },
  { id: 'glass', name: '玻璃蚵', tier: 3, w: 4, food: 'oyster', g: [14, 30],
    desc: '整顆半透明，什麼都看得見，沒有祕密，也沒有尊嚴。', line: '什麼都看得見，包括你的表情。',
    model: { shape: 'oval', col: [0xd8eef4, 0x8ab8c8, 0xf4fcff], mat: 'glass', ribs: 10, seed: 35 } },
  { id: 'neon', name: '霓虹蚵', tier: 3, w: 3, food: 'oyster', cond: 'night', g: [14, 30],
    desc: '殼是粉紅、藍、黃三色霓虹，懷疑牠是從哪間店的招牌掉下來的。', line: '老闆，這顆有開嗎？',
    model: { shape: 'oval', col: [0xff4fa8, 0x2fa8ff, 0xffe04a], mat: 'neon', feat: ['neonStripes'], seed: 36 } },
];

export const OY_TIER = ['普通', '少見', '稀有', '傳說'] as const;
export const OY_TIER_CLASS = ['common', 'uncommon', 'rare', 'legend'] as const;
export const OY_BY_ID: Readonly<Record<string, OyKind>> = Object.fromEntries(OY_KINDS.map(k => [k.id, k]));
export const oyIndex = (id: string) => OY_KINDS.findIndex(k => k.id === id);
/** 圖鑑排序：普通 → 少見 → 稀有 → 傳說，同一級照表的順序（之後新增的接在同級最後） */
export const oyDexOrder = (): OyKind[] => OY_KINDS.map((k, i) => ({ k, i })).sort((a, b) => a.k.tier - b.k.tier || a.i - b.i).map(x => x.k);
/** 外傘頂洲原本的大蚵算進圖鑑的哪一格 */
export const OY_BIG_ID = 'big';
