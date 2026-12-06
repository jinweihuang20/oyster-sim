/**
 * 蚵仔圖鑑：蚵仔本身的品種（外形、顏色、大小、狀態、表情、個性）。
 * 硬規則：
 * - 只能在陣列「最末」追加；存檔用 id，禁止插入／刪除／重排／改 id。
 * - 殼裡找到的東西屬於奇物（shop/oddities.ts），這裡不放；名稱不可和奇物重複。
 * - 說明（desc）只寫外觀和個性，不寫在哪裡、什麼時候、怎麼拿到（同 FISH_DESC 規則）。
 * - 圖鑑裡的蚵仔是「剝出來的肉」（外套膜裙邊、身體、內臟區、閉殼肌），名稱和說明以肉為主，不寫殼。
 * 機率：w 是權重（全部加起來約 10000，相當於萬分比）；稀有度 tier：0 普通、1 少見、2 稀有、3 傳說。
 * 一般蚵仔占大多數；稀有／傳說權重可以是小數，只要大於 0（抽選支援小數權重）。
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
  /** 帶殼外形資料（圖鑑加入時留下；臉盆／手上已改回原始殼，不再用這裡換外觀） */
  model: OyModelSpec;
  /** 剝出來的蚵仔肉 3D 模型（圖鑑用） */
  meat: OyMeatSpec;
};
/** 剝出來的蚵仔肉（圖鑑詳情、縮圖、反應卡、分享卡用） */
export type OyMeatMat = 'wet' | 'matte' | 'shiny' | 'glass' | 'neon';
export type OyMeatFeat = 'dots' | 'sand' | 'leafHat' | 'beard' | 'crown' | 'double' | 'strap' | 'wig' | 'blush' | 'craters' | 'moonRim'
  | 'standing' | 'wrinkles' | 'pebble' | 'seeThrough' | 'stripes' | 'lopsided';
export type OyMeatSpec = {
  shape: OyShape;
  /** 身體（乳白到灰）、外套膜裙邊、裙邊最外圈的深色、內臟區（消化腺）顏色 */
  body: number; mantle: number; edge: number; gut: number;
  mat?: OyMeatMat;
  face?: OyFace;
  /** 身體厚度、裙邊波浪大小、裙邊往上往內捲的程度（倍率／0～1） */
  puff?: number; ruffle?: number; curl?: number;
  feat?: OyMeatFeat[];
  /** 圖鑑檢視時的大小（1＝填滿畫面；小蚵小小一顆） */
  view?: number;
  seed: number;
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
  { id: 'plain', name: '一般蚵仔', tier: 0, w: 9000, food: 'oyster', g: [12, 30],
    desc: '最標準的一顆，標準到沒有任何故事。牠自己也很習慣了。', line: '很普通。普通也是一種福氣。',
    model: { shape: 'oval', col: [SH, SD, SR], seed: 1 },
    meat: { shape:'oval', body:0xf0e8d4, mantle:0xc8c2b2, edge:0x4e484a, gut:0x8a7e58, seed:1 } },
  { id: 'skinny', name: '瘦巴巴的蚵', tier: 0, w: 184, food: 'oyster', g: [6, 14],
    desc: '一片薄薄的肉，薄到像紙。肉在懷疑人生，盤子在懷疑肉。', line: '要不要先請牠吃頓飯？',
    model: { shape: 'thin', col: [0xcfc8b8, 0x75695c, 0xeee8dc], face: 'meh', puff: 0.55, seed: 2 },
    meat: { shape:'thin', body:0xe0dccd, mantle:0xbcb8aa, edge:0x5a5658, gut:0x948a6a, face:'meh', puff:0.5, ruffle:0.7, seed:2 } },
  { id: 'crooked', name: '歪嘴蚵', tier: 0, w: 115, food: 'oyster', g: [10, 26],
    desc: '裙邊歪向一邊，嘴角也跟著歪，像冷笑話講到一半。', line: '那個笑話後半段呢？',
    model: { shape: 'oval', col: [0xd2cab8, 0x6a5e50, 0xece6da], face: 'crooked', frill: 1.4, seed: 3 },
    meat: { shape:'oval', body:0xeee4cf, mantle:0xc4bcaa, edge:0x4a4446, gut:0x84764c, face:'crooked', feat:['lopsided'], ruffle:1.3, seed:3 } },
  { id: 'chubby', name: '圓滾滾的蚵', tier: 0, w: 92, food: 'oyster', g: [18, 36],
    desc: '圓得很有個性，放哪都想滾走，好像急著去別的地方。', line: '抓好，牠要滾走了。',
    model: { shape: 'round', col: [0xdcd4c2, 0x7a6e60, 0xf4efe4], puff: 1.6, seed: 4 },
    meat: { shape:'round', body:0xf6eedb, mantle:0xd0c8b4, edge:0x544e50, gut:0x8c8058, puff:1.6, ruffle:0.9, seed:4 } },
  { id: 'darkface', name: '黑臉蚵', tier: 0, w: 80, food: 'oyster', g: [12, 28],
    desc: '裙邊黑得一圈到底，臉上還有幾道黑線。不是生氣，是天生的，但看起來真的很不爽。', line: '牠沒生氣。大概啦。',
    model: { shape: 'oval', col: [0x5a554e, 0x2a2622, 0x8a847a], face: 'frownLines', seed: 5 },
    meat: { shape:'oval', body:0xb4afa4, mantle:0x5a5658, edge:0x1c1a1c, gut:0x4a4234, face:'frownLines', seed:5 } },
  { id: 'eyeroll', name: '白眼蚵', tier: 0, w: 69, food: 'oyster', g: [12, 28],
    desc: '肉上兩塊白斑，永遠在對你翻白眼。', line: '你剛剛被一顆蚵翻白眼了。',
    model: { shape: 'oval', col: [0xc8c0b0, 0x62584c, 0xe6e0d4], face: 'eyeRoll', seed: 6 },
    meat: { shape:'oval', body:0xeee6d2, mantle:0xc6c0b0, edge:0x504a4c, gut:0x887c58, face:'eyeRoll', seed:6 } },
  { id: 'flipflop', name: '夾腳拖蚵', tier: 0, w: 57, food: 'oyster', g: [14, 30],
    desc: '又扁又長，整顆就是一隻夾腳拖，而且只有一隻。', line: '另一隻在哪裡？',
    model: { shape: 'flipflop', col: [0xd0c8b6, 0x6c6052, 0xeae4d8], feat: ['strap'], puff: 0.5, seed: 7 },
    meat: { shape:'flipflop', body:0xeee6d2, mantle:0xc8c2b2, edge:0x4e484a, gut:0x8a7e58, feat:['strap'], puff:0.55, seed:7 } },
  { id: 'barnacle', name: '雀斑蚵', tier: 0, w: 46, food: 'oyster', g: [16, 34],
    desc: '滿身都是小斑點，每一顆都有自己的想法，數到一半一定會數錯。', line: '你數得清牠有幾顆斑嗎？',
    model: { shape: 'oval', col: [0xcac2b0, 0x6a5e50, 0xe4ded0], feat: ['barnacles'], seed: 8 },
    meat: { shape:'oval', body:0xf0e6cf, mantle:0xc8bfaa, edge:0x4e484a, gut:0x8a7c54, feat:['dots'], seed:8 } },
  { id: 'sleepy', name: '睡不飽的蚵', tier: 0, w: 34, food: 'oyster', g: [10, 26],
    desc: '整塊肉軟趴趴地攤著，一副還想再睡五分鐘。', line: '噓，牠還在睡。',
    model: { shape: 'oval', col: [0xd4ccbc, 0x72665a, 0xeee8dc], face: 'sleepy', seed: 9 },
    meat: { shape:'oval', body:0xe8e2d2, mantle:0xc0baa8, edge:0x58545a, gut:0x90846a, face:'sleepy', puff:0.8, ruffle:0.8, seed:9 } },
  { id: 'sandy', name: '沙沙的蚵', tier: 0, w: 23, food: 'oyster', g: [12, 28],
    desc: '全身是沙，好像剛在沙堆裡打完滾，還一臉滿足。', line: '咬下去前請先洗乾淨。',
    model: { shape: 'oval', col: [0xd8c49a, 0x8a7350, 0xeedcb4], feat: ['sand'], seed: 10 },
    meat: { shape:'oval', body:0xe2d2a8, mantle:0xc8b488, edge:0x6a5a40, gut:0x8a7448, feat:['sand'], seed:10 } },
  // ---------- 少見（tier 1） ----------
  { id: 'big', name: '大蚵', tier: 1, w: 68, food: 'bigoy', g: [40, 80],
    desc: '比一般的大一圈，自己也知道，走路有風。', line: '這顆很大，牠自己也知道。',
    model: { shape: 'oval', col: [0xd6cba8, 0x74664c, 0xf0e6c8], puff: 1.2, basin: 1.35, feat: ['bigRings'], seed: 11 },
    meat: { shape:'oval', body:0xf4ecd4, mantle:0xcec6b0, edge:0x504a4c, gut:0x8c8058, puff:1.25, ruffle:1.2, seed:11 } },
  { id: 'mini', name: '超迷你蚵', tier: 1, w: 45, food: 'oyster', g: [2, 5],
    desc: '小到要瞇眼確認真的是蚵。個子小，脾氣大。', line: '個子小，脾氣大。',
    model: { shape: 'oval', col: [0xdcd4c4, 0x786c5e, 0xf4eee4], face: 'grumpy', basin: 0.55, view: 0.5, seed: 12 },
    meat: { shape:'oval', body:0xf0e8d6, mantle:0xc8c2b2, edge:0x4e484a, gut:0x8a7e58, face:'grumpy', view:0.5, seed:12 } },
  { id: 'heart', name: '愛心蚵', tier: 1, w: 34, food: 'oyster', g: [14, 30],
    desc: '整塊肉長成愛心形。全場最會做公關的一顆，還是被剝了。', line: '牠用整個身體在說愛你。',
    model: { shape: 'heart', col: [0xe8c8c4, 0x9a6460, 0xf8e6e2], feat: ['blush'], face: 'smile', seed: 13 },
    meat: { shape:'heart', body:0xf6e0dc, mantle:0xe0b8b4, edge:0x8a5a60, gut:0xa07070, feat:['blush'], face:'smile', seed:13 } },
  { id: 'grumpy', name: '臭臉蚵', tier: 1, w: 27, food: 'oyster', g: [12, 30],
    desc: '嘴角往下垂得很有決心，感覺打從出生那刻就不太開心。', line: '牠現在很不開心，因為你。',
    model: { shape: 'oval', col: [0xbab2a2, 0x5a5046, 0xdad4c8], face: 'grumpy', seed: 14 },
    meat: { shape:'oval', body:0xd8d2c4, mantle:0xaaa498, edge:0x3c3a3e, gut:0x78704e, face:'grumpy', seed:14 } },
  { id: 'smiley', name: '笑嘻嘻的蚵', tier: 1, w: 23, food: 'oyster', g: [12, 30],
    desc: '臉上的弧度像笑臉，笑得非常誠懇，讓人下筷有點罪惡感。但還是會下。', line: '牠對你笑。你下得了筷嗎？',
    model: { shape: 'oval', col: [0xe2d8be, 0x7e6e52, 0xf6eed8], face: 'smile', seed: 15 },
    meat: { shape:'oval', body:0xf8f0d8, mantle:0xe0d4b0, edge:0x6a5a48, gut:0x9a8a5a, face:'smile', seed:15 } },
  { id: 'square', name: '方塊蚵', tier: 1, w: 18, food: 'oyster', g: [16, 32],
    desc: '方方正正，像被誰偷偷用模具壓過。', line: '這顆可以拿去疊積木。',
    model: { shape: 'square', col: [0xd0cab8, 0x6a6052, 0xebe6da], ribs: 0, seed: 16 },
    meat: { shape:'square', body:0xeee6d4, mantle:0xc8c2b2, edge:0x4e484a, gut:0x8a7e58, seed:16 } },
  { id: 'sunburnt', name: '曬傷蚵', tier: 1, w: 14, food: 'oyster', cond: 'day', g: [12, 28],
    desc: '肉被曬成焦糖色，裙邊還微微捲起，一副被生活曬傷的樣子。', line: '幫牠擦點防曬吧。',
    model: { shape: 'oval', col: [0xd89a62, 0x7a3c1e, 0xf0c08a], face: 'meh', seed: 17 },
    meat: { shape:'oval', body:0xe8b878, mantle:0xcc8a48, edge:0x5a2c14, gut:0x8a5a30, face:'meh', curl:0.35, ruffle:1.5, seed:17 } },
  { id: 'surprised', name: '嚇一跳的蚵', tier: 1, w: 9, food: 'oyster', g: [12, 28],
    desc: '嘴張成圓圓的 O，像剛聽到蚵仔煎又漲價。', line: '牠比你還驚訝。',
    model: { shape: 'round', col: [0xd6cebe, 0x6e6254, 0xf0eadc], face: 'surprised', seed: 18 },
    meat: { shape:'round', body:0xf2eada, mantle:0xcac4b4, edge:0x524c4e, gut:0x8a7e5a, face:'surprised', seed:18 } },
  { id: 'standing', name: '立正蚵', tier: 1, w: 7, food: 'oyster', g: [14, 30],
    desc: '別的蚵都攤著，只有牠挺得直挺挺，不知道在堅持什麼。', line: '稍息。牠不要。',
    model: { shape: 'long', col: [0xd2cab8, 0x665a4c, 0xece6da], feat: ['standing'], face: 'proud', seed: 19 },
    meat: { shape:'long', body:0xeee6d4, mantle:0xc8c2b2, edge:0x4a4446, gut:0x887c58, feat:['standing'], face:'proud', puff:1.1, seed:19 } },
  { id: 'hat', name: '戴帽蚵', tier: 1, w: 5, food: 'oyster', g: [14, 30],
    desc: '頭上不知道從哪來的一小片青菜葉，剛好當帽子，走在流行尖端。', line: '今天的穿搭重點是帽子。',
    model: { shape: 'oval', col: [0xd4ccba, 0x6c6052, 0xeee8dc], feat: ['hat'], face: 'proud', seed: 20 },
    meat: { shape:'oval', body:0xf0e8d4, mantle:0xc8c2b2, edge:0x4e484a, gut:0x8a7e58, feat:['leafHat'], face:'proud', seed:20 } },
  // ---------- 稀有（tier 2） ----------
  { id: 'stone', name: '石蚵', tier: 2, w: 9.310, food: 'rockoy', g: [20, 45],
    desc: '肉緊實得像一顆小石頭，而且牠本人也這麼認為。', line: '你剛剛剝出了一顆石頭。好像。',
    model: { shape: 'oval', col: [0x8f8a7e, 0x4a463e, 0xaaa496], feat: ['rock'], ribs: 0, puff: 1.5, seed: 21 },
    meat: { shape:'oval', body:0xa8a498, mantle:0x8a867a, edge:0x3e3a36, gut:0x6a6450, mat:'matte', feat:['pebble'], puff:1.5, ruffle:0.35, seed:21 } },
  { id: 'taiwan', name: '台灣蚵', tier: 2, w: 6.983, food: 'oyster', g: [18, 36],
    desc: '整塊肉的輪廓是一座小小的台灣，連花東的弧度都對。看起來很有國際觀。', line: '你剛剛剝出了一座寶島。',
    model: { shape: 'taiwan', col: [0xb8c8a0, 0x4e6a3e, 0xdce8c8], ribs: 0, seed: 22 },
    meat: { shape:'taiwan', body:0xcfe0b4, mantle:0xa6c086, edge:0x4a6a3a, gut:0x7a8a4a, seed:22 } },
  { id: 'brow', name: '挑眉蚵', tier: 2, w: 6.207, food: 'oyster', g: [14, 30],
    desc: '兩條粗眉毛高高挑起，表情像在問：你剛剛是不是偷看我？', line: '牠挑眉看你。你先移開視線了。',
    model: { shape: 'oval', col: [0xd0c6b2, 0x62564a, 0xeae2d4], face: 'browRaise', seed: 23 },
    meat: { shape:'oval', body:0xeee4d0, mantle:0xc6bea8, edge:0x4a4448, gut:0x86784e, face:'browRaise', seed:23 } },
  { id: 'fat', name: '胖到爆的蚵', tier: 2, w: 4.966, food: 'oyster', g: [36, 70],
    desc: '肉多到像一顆鼓鼓的小枕頭，裙邊被撐得平平的，像穿了太小件的衣服。', line: '裙邊：我已經盡力了。',
    model: { shape: 'round', col: [0xd8d0be, 0x74685a, 0xf2ece0], feat: ['fatMeat'], puff: 1.3, basin: 1.2, seed: 24 },
    meat: { shape:'round', body:0xf6eac8, mantle:0xdcd0ac, edge:0x6a5e4a, gut:0xa08c50, puff:1.8, ruffle:0.6, seed:24 } },
  { id: 'moon', name: '月亮蚵', tier: 2, w: 4.345, food: 'oyster', g: [16, 32],
    desc: '圓得像滿月，身上有幾個淡淡的坑，邊緣一圈柔柔的亮。很適合拍照，不適合解釋。', line: '今晚的月亮在你手上。',
    model: { shape: 'round', col: [0xf4ecd0, 0xc8b888, 0xfffaea], feat: ['moonRim'], ribs: 0, rings: 3, seed: 25 },
    meat: { shape:'round', body:0xfaf2d4, mantle:0xefe3b8, edge:0xcdbd8c, gut:0xd4c490, feat:['craters','moonRim'], ruffle:0.6, seed:25 } },
  { id: 'elder', name: '老前輩蚵', tier: 2, w: 3.724, food: 'oyster', g: [24, 48],
    desc: '裙邊垂著一圈長長的細絲，像一把鬍子，滿臉皺紋，一臉資深，一看就是老大哥。', line: '前輩好。請多指教。',
    model: { shape: 'oval', col: [0xa8a090, 0x4e463c, 0xc8c0b0], feat: ['beard', 'barnacles'], face: 'stern', rings: 9, seed: 26 },
    meat: { shape:'oval', body:0xbab6a8, mantle:0x8e8a7e, edge:0x36343a, gut:0x6a6248, feat:['beard','wrinkles'], face:'stern', ruffle:1.3, seed:26 } },
  { id: 'double', name: '雙層樓蚵', tier: 2, w: 3.103, food: 'oyster', g: [26, 50],
    desc: '兩塊肉疊在一起長，像一棟小套房，上下樓鄰居互相不太說話。', line: '樓上樓下，各過各的。',
    model: { shape: 'oval', col: [0xd2cab6, 0x6a5e50, 0xece6d8], feat: ['double'], seed: 27 },
    meat: { shape:'oval', body:0xf0e6d0, mantle:0xc8c0ae, edge:0x4e484a, gut:0x8a7c54, feat:['double'], seed:27 } },
  { id: 'seasick', name: '暈船蚵', tier: 2, w: 2.483, food: 'oyster', cond: 'tide', g: [12, 28],
    desc: '整塊肉泛著淡淡的綠，表情寫著：我現在什麼都不想說。', line: '讓牠靜一靜。',
    model: { shape: 'oval', col: [0xbcd2b0, 0x5a7650, 0xdcecd0], face: 'dizzy', seed: 28 },
    meat: { shape:'oval', body:0xcfe4b8, mantle:0xa8c890, edge:0x44603c, gut:0x5a7a3a, face:'dizzy', seed:28 } },
  { id: 'shy', name: '害羞蚵', tier: 2, w: 2.328, food: 'oyster', g: [12, 28],
    desc: '被看一眼就把裙邊往中間縮，臉還紅紅的，社交恐懼的代表。', line: '不要一直看牠，牠會害羞。',
    model: { shape: 'oval', col: [0xe4d2ca, 0x8a645a, 0xf6e8e2], face: 'shy', feat: ['blush'], seed: 29 },
    meat: { shape:'oval', body:0xf4dcd4, mantle:0xe0b8b0, edge:0x8a5a56, gut:0xa87c70, feat:['blush'], face:'shy', curl:1, seed:29 } },
  { id: 'shiny', name: '反光蚵', tier: 2, w: 1.551, food: 'oyster', g: [14, 30],
    desc: '整塊肉亮到會反光，讓人懷疑牠昨天有保養。', line: '亮到你看見自己的臉。',
    model: { shape: 'oval', col: [0xe8e4ea, 0x8a8494, 0xffffff], mat: 'shiny', seed: 30 },
    meat: { shape:'oval', body:0xf0eef2, mantle:0xd0ccd8, edge:0x6a6678, gut:0xa098b0, mat:'shiny', seed:30 } },
  // ---------- 傳說（tier 3） ----------
  { id: 'king', name: '蚵仔王', tier: 3, w: 1.395, food: 'oyster', g: [40, 90],
    desc: '裙邊一圈鋸齒像皇冠。牠覺得自己是王，剝的人覺得牠是蚵。', line: '牠很有自信，你要不要先道歉？',
    model: { shape: 'oval', col: [0xd8c088, 0x7a5a28, 0xf4e2b0], feat: ['crown'], face: 'proud', puff: 1.2, basin: 1.15, seed: 31 },
    meat: { shape:'oval', body:0xf2dc98, mantle:0xd8b860, edge:0x7a5a20, gut:0xa88438, feat:['crown'], face:'proud', puff:1.2, seed:31 } },
  { id: 'judge', name: '審判官蚵', tier: 3, w: 1.163, food: 'oyster', g: [8, 18],
    desc: '兩旁頂著白色捲髮，眉頭深鎖，眼神在說：看什麼看？有話直說。', line: '牠在看你，而且牠要開庭了。',
    model: { shape: 'oval', col: [0xc4bcae, 0x544a40, 0xe2dcd0], feat: ['open'], face: 'stern', seed: 32 },
    meat: { shape:'oval', body:0xe4dfd0, mantle:0xbab4a4, edge:0x3a363a, gut:0x70684c, feat:['wig'], face:'stern', seed:32 } },
  { id: 'basin', name: '大如臉盆的蚵', tier: 3, w: 0.930, food: 'bigoy', g: [1800, 3500],
    desc: '一塊肉就比臉盆還大，碗完全放不下。阿婆說先拍照，再想怎麼切。', line: '先拍照，再想怎麼切。',
    model: { shape: 'oval', col: [0xccc2aa, 0x605442, 0xe8e0cc], feat: ['bigRings', 'barnacles'], rings: 12, puff: 1.3, basin: 1.75, seed: 33 },
    meat: { shape:'oval', body:0xeee4cc, mantle:0xc2baa4, edge:0x464044, gut:0x7e7250, feat:['wrinkles'], puff:1.3, ruffle:1.8, seed:33 } },
  { id: 'sesame', name: '比芝麻還小的蚵', tier: 3, w: 0.698, food: 'oyster', g: [0.2, 0.6],
    desc: '小到要拿放大鏡找肉在哪。也有可能只是一顆很有志氣的沙。', line: '你確定這不是一粒沙？',
    model: { shape: 'oval', col: [0xdcd4c4, 0x786c5e, 0xf4eee4], face: 'proud', basin: 0.35, view: 0.24, seed: 34 },
    meat: { shape:'oval', body:0xf0e8d6, mantle:0xc8c2b2, edge:0x4e484a, gut:0x8a7e58, face:'proud', view:0.24, seed:34 } },
  { id: 'glass', name: '玻璃蚵', tier: 3, w: 0.465, food: 'oyster', g: [14, 30],
    desc: '整塊半透明，連內臟都看得一清二楚，沒有祕密，也沒有尊嚴。', line: '什麼都看得見，包括你的表情。',
    model: { shape: 'oval', col: [0xd8eef4, 0x8ab8c8, 0xf4fcff], mat: 'glass', ribs: 10, seed: 35 },
    meat: { shape:'oval', body:0xd8eef4, mantle:0xb4dce8, edge:0x6ab0c8, gut:0x8ac0a8, mat:'glass', feat:['seeThrough'], seed:35 } },
  { id: 'neon', name: '霓虹蚵', tier: 3, w: 0.349, food: 'oyster', cond: 'night', g: [14, 30],
    desc: '肉是粉紅、藍、黃三色霓虹，懷疑牠是從哪間店的招牌掉下來的。', line: '老闆，這顆有開嗎？',
    model: { shape: 'oval', col: [0xff4fa8, 0x2fa8ff, 0xffe04a], mat: 'neon', feat: ['neonStripes'], seed: 36 },
    meat: { shape:'oval', body:0x2fa8ff, mantle:0xff4fa8, edge:0xffe04a, gut:0xffe04a, mat:'neon', feat:['stripes'], seed:36 } },
];

export const OY_TIER = ['普通', '少見', '稀有', '傳說'] as const;
export const OY_TIER_CLASS = ['common', 'uncommon', 'rare', 'legend'] as const;
export const OY_BY_ID: Readonly<Record<string, OyKind>> = Object.fromEntries(OY_KINDS.map(k => [k.id, k]));
export const oyIndex = (id: string) => OY_KINDS.findIndex(k => k.id === id);
/** 圖鑑排序：普通 → 少見 → 稀有 → 傳說，同一級照表的順序（之後新增的接在同級最後） */
export const oyDexOrder = (): OyKind[] => OY_KINDS.map((k, i) => ({ k, i })).sort((a, b) => a.k.tier - b.k.tier || a.i - b.i).map(x => x.k);
/** 外傘頂洲原本的大蚵算進圖鑑的哪一格 */
export const OY_BIG_ID = 'big';
