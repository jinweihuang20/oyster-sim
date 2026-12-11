/**
 * 釣魚提示（雜貨店「釣具」、釣魚「換餌」、魚類圖鑑共用）：每種餌／假魚適合的水層、釣法和代表目標魚；
 * 圖鑑沒釣過的魚顯示「出沒線索」、釣過的魚顯示「推薦假餌／餌料」。
 *
 * 全部照伺服器 StatsServer/Plaza/PlazaWorld.Fish.cs 的判定算（不要自己猜）：
 * - FISH_TAGS＝FishTable 每種魚的 Tags
 * - ITEM_LIKES＝FishLikes：每種餌／假魚本身吸引的標籤（不含拖釣、蚵棚、深水、夜晚這些狀況）
 * - LURE_FAV＝FishLureFav：假魚特別對味的魚（權重 +4）
 * - BIG_LURES＝FishBigLures（傳說、巨物比較多）、SQUID_LURES＝FishSquidLures（其他假魚釣頭足類 ×0.3）
 * - 木蝦（egi）FishGiantPct＝0：釣不到巨物
 * 伺服器改了這幾張表，這裡要跟著改（fishHints.test.ts 會在旁邊有伺服器原始碼時自動比對）。
 */
import { FISH, LURE_KEYS, TROLL_LURES, ITEM_NAME, type ItemKey, type LureKey, type BaitKey } from './fishLogic';
import { FISH_SPECIES } from './fishModel';
import { directionOf } from './baitCatalog';

export type FishTag = 'float' | 'pred' | 'deep' | 'bottom' | 'surf' | 'troll' | 'night' | 'rack' | 'squid' | 'giant';

/** 伺服器 FishTable 的 Tags（id → 標籤） */
export const FISH_TAGS: Readonly<Record<string, readonly FishTag[]>> = {
  kurodai: ['float', 'rack'], kisu: ['float'], aigo: ['float', 'rack'], aji: ['float', 'pred'], hata: ['bottom', 'rack'], isaki: ['float', 'night'],
  tachiuo: ['night', 'pred'], suzuki: ['pred', 'surf'], katsuo: ['troll', 'deep', 'pred'], kanpachi: ['troll', 'deep'], torahata: ['bottom', 'rack'], shiira: ['surf', 'troll'],
  gt: ['surf', 'pred', 'deep'], tamakai: ['bottom', 'deep'], kajiki: ['troll', 'deep'], maguro: ['deep', 'troll', 'night'],
  sawara: ['pred', 'surf', 'troll'], sugi: ['deep', 'bottom', 'pred'], aoriika: ['squid', 'rack', 'night'], kouika: ['squid', 'bottom', 'rack'],
  kurokajiki: ['troll', 'deep', 'surf'], mebachi: ['deep', 'troll', 'night'],
  shumoku: ['giant', 'deep', 'troll'], manbou: ['giant', 'surf', 'deep'],
  hanguoyu: ['float', 'rack'],
  madai: ['float', 'bottom', 'deep'], bora: ['float', 'rack', 'surf'], fugu: ['float', 'bottom', 'rack'],
  akahata: ['bottom', 'rack', 'deep'], hirame: ['bottom', 'pred'], kamasu: ['pred', 'deep', 'troll'], tako: ['squid', 'bottom', 'rack'],
  ei: ['bottom', 'deep', 'night'], ryugu: ['deep', 'night', 'pred'],
  manta: ['giant', 'surf', 'troll', 'deep'], jinbei: ['giant', 'surf', 'troll'], daiouika: ['squid', 'giant', 'deep', 'night'],
  // 2026-11-30 新魚種
  tsubame: ['float', 'pred', 'surf'], kurohoshi: ['float', 'rack'],
  gomafuedai: ['bottom', 'rack', 'night', 'pred'], hamo: ['bottom', 'night'], nodoguro: ['bottom', 'deep'],
  barramundi: ['pred', 'surf', 'night'], karasumi: ['float', 'rack'], kihada: ['deep', 'troll', 'pred'], wahoo: ['troll', 'pred'], gusoku: ['bottom', 'deep', 'night'],
  itachizame: ['giant', 'deep', 'night'], nitari: ['giant', 'surf', 'deep', 'troll'], shirokajiki: ['giant', 'troll', 'deep'], mekajiki: ['giant', 'deep', 'night'], megamouth: ['giant', 'deep', 'night'],
  // 2026-12-01 白天傳說／巨物
  nanyouhata: ['bottom', 'rack', 'pred'], hiramasa: ['troll', 'pred'], amadai: ['bottom', 'deep'], ishidai: ['bottom', 'pred'], akafude: ['bottom', 'deep'],
  aozame: ['giant', 'deep', 'troll'], yoshikiri: ['giant', 'deep', 'troll'], kue: ['giant', 'bottom', 'deep'], ushizame: ['giant', 'pred', 'surf'], shirowani: ['giant', 'pred'],
  // 2026-12-06 魚群湧現限定
  muroaji: ['float', 'pred'], binnaga: ['pred', 'troll', 'deep'], kurotogari: ['giant', 'pred', 'deep', 'troll'],
  // 2026-12-11 新魚種 20 種
  sabahii: ['float', 'rack', 'surf'], izumidai: ['float'], saba: ['float', 'pred'], mejina: ['float', 'rack', 'bottom'],
  yariika: ['squid', 'night'], kawahagi: ['float', 'rack', 'bottom'], tobiuo: ['surf', 'pred', 'troll'], managatsuo: ['float', 'deep', 'night'], budai: ['bottom', 'rack'],
  akamanbou: ['deep', 'night'], meganemochi: ['bottom', 'pred'], tarpon: ['pred', 'surf', 'night'], sakatazame: ['bottom'], onikamasu: ['pred', 'deep'], oumugai: ['deep', 'night', 'bottom'],
  hohojiro: ['giant', 'deep'], nokogiriei: ['giant', 'bottom', 'deep'], sirakansu: ['giant', 'deep', 'night'], kagurazame: ['giant', 'deep', 'night', 'bottom'], mitsukurizame: ['giant', 'deep'],
};

/** 伺服器 FishLikes：餌／假魚本身吸引的標籤（垂釣竿另外再加 float） */
export const ITEM_LIKES: Readonly<Record<ItemKey, readonly FishTag[]>> = {
  minnow: ['pred'], jig: ['deep'], soft: ['bottom'], popper: ['surf'], stickbait: ['surf', 'pred'], trollskirt: ['troll'],
  slowjig: ['deep', 'bottom'], egi: ['squid', 'bottom'], vib: ['pred', 'deep'], tairubber: ['bottom', 'deep'], deepcrank: ['pred', 'bottom'],
  squidjig: ['squid', 'night'], worm: ['bottom'], squid: ['night'], oyster: [], shrimp: [],
  glowjig: ['deep', 'night'], flyfish: ['troll', 'pred'], mackerel: ['bottom', 'night'], sunjig: ['deep', 'bottom'],
  swimbait: ['pred', 'bottom'],
};

/** 伺服器 FishLureFav：假魚特別對味的魚 */
export const LURE_FAV: Readonly<Partial<Record<LureKey, readonly string[]>>> = {
  stickbait: ['gt', 'shiira', 'sawara', 'kurokajiki', 'mebachi', 'shumoku', 'manta', 'hiramasa', 'ushizame'],
  trollskirt: ['kurokajiki', 'kajiki', 'shiira', 'maguro', 'mebachi', 'shumoku', 'jinbei', 'hiramasa', 'aozame', 'yoshikiri'],
  slowjig: ['tamakai', 'torahata', 'kanpachi', 'sugi', 'mebachi', 'manbou', 'shumoku', 'jinbei', 'nanyouhata', 'amadai', 'ishidai', 'akafude', 'kue', 'shirowani'],
  egi: ['aoriika', 'kouika', 'tako'],
  vib: ['kamasu', 'kanpachi', 'sawara', 'katsuo', 'suzuki', 'ryugu', 'gt', 'aji', 'manta'],
  tairubber: ['madai', 'hirame', 'akahata', 'torahata', 'tamakai', 'ei', 'fugu', 'hata', 'nanyouhata', 'amadai', 'ishidai', 'akafude', 'kue'],
  deepcrank: ['madai', 'suzuki', 'akahata', 'bora', 'torahata', 'kamasu', 'shiira', 'ei'],
  squidjig: ['tachiuo', 'tako', 'aoriika', 'kouika', 'daiouika', 'ryugu', 'madai'],
  glowjig: ['mekajiki', 'megamouth', 'gusoku', 'nodoguro', 'ryugu', 'daiouika'],
  flyfish: ['kihada', 'wahoo', 'shirokajiki', 'nitari', 'kurokajiki', 'shiira', 'aozame', 'yoshikiri'],
  sunjig: ['nanyouhata', 'akafude', 'kue', 'shirowani', 'ushizame'],
  swimbait: ['onikamasu', 'tarpon', 'sakatazame', 'nokogiriei', 'kagurazame', 'meganemochi', 'gt', 'suzuki', 'hirame', 'sugi'],
};
export const BIG_LURES: readonly LureKey[] = ['stickbait', 'trollskirt', 'slowjig', 'glowjig', 'flyfish', 'sunjig', 'swimbait'];
export const SQUID_LURES: readonly LureKey[] = ['egi', 'squidjig'];
const BAIT_KEYS: readonly BaitKey[] = ['oyster', 'shrimp', 'worm', 'squid', 'mackerel'];
const isBait = (k: ItemKey): k is BaitKey => (BAIT_KEYS as readonly string[]).includes(k);

const spOf = (id: string) => FISH_SPECIES.find(s => s.id === id);
const hasTag = (id: string, t: FishTag) => (FISH_TAGS[id] ?? []).includes(t);

/**
 * 這個餌／假魚對這條魚有多對味（只看餌料本身，跟伺服器 FishWeights 同算法）：
 * 1 ＋ 2×符合的標籤（垂釣多一個 float）＋ 對味魚 4；頭足類被木蝦／小透抽軟餌以外的假魚 ×0.3；木蝦遇到巨物＝0。
 * 另外加一點點（不影響「有沒有對味」）反映伺服器稀有度加成：進階大物路亞對傳說／巨物 +1。
 */
export function itemScore(item: ItemKey, sp: string): number {
  const tags = FISH_TAGS[sp]; const s = spOf(sp);
  if (!tags || !s) return 0;
  const bait = isBait(item);
  if (item === 'egi' && s.tier >= 3) return 0;
  let n = ITEM_LIKES[item].filter(t => tags.includes(t)).length;
  if (bait && tags.includes('float')) n += 1;
  let x = 1 + 2 * n;
  if (!bait && LURE_FAV[item as LureKey]?.includes(sp)) x += 4;
  if (!bait && !SQUID_LURES.includes(item as LureKey) && tags.includes('squid')) x *= 0.3;
  if (!bait && s.tier >= 2 && !tags.includes('squid') && BIG_LURES.includes(item as LureKey)) x += 1;
  return x;
}
/** 有對味（至少一個標籤符合或是對味魚，而且沒被打折）：提示裡寫的目標魚都要過這關 */
export const itemGood = (item: ItemKey, sp: string) => itemScore(item, sp) >= 3;

// ---------------- 雜貨店／換餌：每種餌／假魚的提示 ----------------
export type ItemHint = {
  /** 適合水層／釣法 */
  how: string;
  /** 代表目標魚（都要 itemGood） */
  fish: readonly string[];
  /** 大物／巨物補充（可以寫魚名，寫的魚也要 itemGood） */
  big?: string;
  /** big 裡提到的魚（測試用，要 itemGood） */
  bigFish?: readonly string[];
};

export const ITEM_HINT: Readonly<Record<ItemKey, ItemHint>> = {
  oyster: { how: '垂釣・每天免費 20 塊・蚵棚附近魚多', fish: ['kurodai', 'aigo', 'hanguoyu', 'kisu'] },
  shrimp: { how: '垂釣・什麼魚都吃一點', fish: ['kurodai', 'kisu', 'aji', 'isaki', 'bora'] },
  worm: { how: '垂釣・貼底魚愛吃・稀有魚多', fish: ['madai', 'fugu', 'hata', 'torahata', 'hirame'] },
  squid: { how: '垂釣・晚上 18–05 咬餌最好', fish: ['isaki', 'tachiuo', 'aoriika'] },
  minnow: { how: '各水層巡游・會游會潛・可拖釣', fish: ['aji', 'suzuki', 'tachiuo', 'sawara', 'kamasu'] },
  jig: { how: '深水・可拖釣', fish: ['katsuo', 'kanpachi', 'madai', 'kamasu'], big: '深水大物：黑鮪魚、浪人鰺', bigFish: ['maguro', 'gt'] },
  soft: { how: '底層貼底慢收', fish: ['hata', 'torahata', 'hirame', 'akahata', 'fugu'] },
  popper: { how: '表層濺水花・只有清晨／黃昏有效・晚上沒用', fish: ['suzuki', 'shiira', 'sawara', 'bora'], big: '大物：浪人鰺', bigFish: ['gt'] },
  stickbait: { how: '表層 S 形滑行・整天有效・可拖釣・大物加成', fish: ['gt', 'sawara', 'shiira', 'suzuki', 'kurokajiki'], big: '有機會中巨物（雙髻鯊、鬼蝠魟）', bigFish: ['shumoku', 'manta'] },
  trollskirt: { how: '坐船拖釣最強・大物加成', fish: ['shiira', 'kajiki', 'maguro', 'kurokajiki', 'mebachi'], big: '有機會中巨物（雙髻鯊、鯨鯊）', bigFish: ['shumoku', 'jinbei'] },
  slowjig: { how: '深水底層・慢抽飄落・大物加成', fish: ['sugi', 'kanpachi', 'torahata', 'tamakai', 'mebachi'], big: '有機會中深海巨物（翻車魚、雙髻鯊）', bigFish: ['manbou', 'shumoku'] },
  egi: { how: '底層蚵棚・專釣頭足類，不咬巨物', fish: ['aoriika', 'kouika', 'tako'] },
  vib: { how: '中深層震動・可拖釣', fish: ['kamasu', 'katsuo', 'kanpachi', 'sawara', 'suzuki'], big: '傳說皇帶魚、浪人鰺，偶有巨物鬼蝠魟', bigFish: ['ryugu', 'gt', 'manta'] },
  tairubber: { how: '深水底層・等速慢收', fish: ['madai', 'hirame', 'akahata', 'torahata'], big: '傳說：龍膽石斑、魟魚', bigFish: ['tamakai', 'ei'] },
  deepcrank: { how: '中深層・會游會潛・可拖釣・好上手', fish: ['suzuki', 'madai', 'bora', 'kamasu', 'akahata'] },
  squidjig: { how: '中底層・夜釣更強・專釣頭足類', fish: ['tachiuo', 'aoriika', 'kouika', 'tako'], big: '有機會中深海巨物（大王烏賊）', bigFish: ['daiouika'] },
  mackerel: { how: '垂釣・血味重的大餌・夜裡大魚多', fish: ['hamo', 'gomafuedai', 'ei'], big: '有機會中巨物（虎鯊只吃這個）', bigFish: ['itachizame'] },
  glowjig: { how: '深水・晚上 19–05 才發光・被光吸引・大物加成', fish: ['nodoguro', 'gusoku', 'ryugu'], big: '有機會中深海巨物（劍旗魚、巨口鯊）', bigFish: ['mekajiki', 'megamouth'] },
  flyfish: { how: '坐船拖釣・船越快越像會飛的魚・大物加成', fish: ['shiira', 'kurokajiki', 'kihada', 'wahoo'], big: '有機會中巨物（立翅旗魚、長尾鯊）', bigFish: ['shirokajiki', 'nitari'] },
  sunjig: { how: '深水・白天 05–19 會反光・晚上幾乎沒用・不能拖釣・大物加成', fish: ['nanyouhata', 'akafude'], big: '有機會中白天的巨物（鞍帶石斑、錐齒鯊、公牛鯊）', bigFish: ['kue', 'shirowani', 'ushizame'] },
  swimbait: { how: '中底層慢速收・只能慢拖・大物加成', fish: ['suzuki', 'hirame', 'sugi', 'gt', 'kamasu'], big: '傳說大魣、大眼海鰱、犁頭鰩最愛，有機會中巨物（鋸鰩、六鰓鯊）', bigFish: ['onikamasu', 'tarpon', 'sakatazame', 'nokogiriei', 'kagurazame'] },
};

// ---------------- 2026-11-30 新魚種的出現條件（伺服器 PlazaWorld.FishReq.cs） ----------------
/**
 * hint＝還沒到過對的時段地點時的線索（不寫魚名，帶一個對得到雜貨店說明的吃餌暗示）；when＝到過（伺服器 seen）或釣過之後的明確條件；
 * 到過之後（第 2 段）的餌方向由 items 經 baitCatalog.directionOf 自動產生（只給分區和短標籤，不寫商品名）；
 * items＝伺服器 FishReq 的 Items（推薦用，順序照寫的）；only＝限定（其他餌完全釣不到）。
 * fishHints.test.ts 會在旁邊有伺服器原始碼時比對 items。
 */
/** speed＝船速硬條件：troll＝拖釣範圍、fast＝快拖、no＝不能拖釣；提示文案由 fishSpeedLine 依 FISH 常數自動產生，不要手寫數字 */
export type FishSpeedNeed = 'troll' | 'fast' | 'no';
/** time＝出現時段落在哪：day＝都在白天 05–19（日光鐵板有效）、night＝都在晚上 19–05（夜光鐵板有效）、any＝兩邊都有 */
export type FishReqTime = 'day' | 'night' | 'any';
export type FishReqHint = { hint: string; when: string; time: FishReqTime; items: readonly ItemKey[]; only?: boolean; speed?: FishSpeedNeed };
export const FISH_REQ: Readonly<Record<string, FishReqHint>> = {
  tsubame: { hint: '天剛亮或快天黑時，浪打上岸的地方，有成群的小魚在搶蝦子', when: '清晨 05–07 或黃昏 17–19・岸邊、碼頭、沙洲或壽島馬桶（不能在深水）', time: 'day', items: ['shrimp', 'oyster', 'worm', 'squid', 'minnow'] },
  kurohoshi: { hint: '白天蚵棚底下，一群圓圓的影子在啃蚵殼', when: '白天 07–17・蚵棚附近', time: 'day', items: ['oyster', 'shrimp'] },
  gomafuedai: { hint: '夜裡的蚵棚和海上那座馬桶旁，有紅色的東西在找蝦子、找掉下來的大塊魚肉', when: '晚上 19–05・蚵棚、碼頭邊或壽島馬桶（不能在深水）', time: 'night', items: ['shrimp', 'mackerel', 'soft', 'deepcrank'] },
  hamo: { hint: '晚上的海底，有東西咬住就不放，最愛有腥味的肉', when: '晚上 19–05・不能拖釣', time: 'night', items: ['worm', 'squid', 'mackerel'], speed: 'no' },
  nodoguro: { hint: '離岸很遠、很深的海底，紅色的高級魚只看貼著底慢慢動的東西', when: '深水（離岸 35m+）・晚上更多', time: 'any', items: ['tairubber', 'slowjig', 'glowjig'] },
  barramundi: { hint: '夜裡潮水開始流的那幾分鐘，港邊有大魚在水裡追小魚', when: '晚上 19–02 而且漂流潮（每小時整點後 20 分鐘）・蚵棚、碼頭邊或壽島馬桶（不能在深水）', time: 'night', items: ['minnow', 'deepcrank', 'stickbait'] },
  karasumi: { hint: '晨昏時的蚵棚邊，肚子特別飽滿的銀色魚群在吃蚵棚上的東西', when: '清晨 05–07 或黃昏 17–19・蚵棚附近或沙洲', time: 'day', items: ['oyster', 'shrimp'] },
  kihada: { hint: '天亮時外海追著會飛的小魚群的黃色魚鰭', when: '清晨 05–08・深水・坐船拖釣', time: 'day', items: ['trollskirt', 'flyfish'], speed: 'troll' },
  wahoo: { hint: '船開得夠快，牠才追得上來，越像逃命的小魚越好', when: '白天 06–18・深水・坐船拖釣，船速要開到拖釣最快的那一段', time: 'day', items: ['flyfish', 'vib', 'deepcrank'], speed: 'fast' },
  gusoku: { hint: '深夜最深的海底，有東西在撿沉下來的魷魚，也會被微光吸引', when: '深夜 22–04・深水・不能拖釣', time: 'night', items: ['squid', 'glowjig'], speed: 'no' },
  itachizame: { hint: '夜裡的外海，整條魚的血味會把牠引來，一般的餌牠看都不看', when: '晚上 19–05・深水', time: 'night', items: ['mackerel', 'squid'], only: true },
  nitari: { hint: '天剛亮的外海，長尾巴追著在水面下 S 形逃竄的小魚', when: '清晨 05–07 或黃昏 17–19・深水', time: 'day', items: ['stickbait', 'flyfish'] },
  shirokajiki: { hint: '潮水流起來時，外海最大的那種會跟在船後追會飛的魚', when: '漂流潮（每小時整點後 20 分鐘）・深水・坐船拖釣', time: 'any', items: ['flyfish', 'trollskirt'], speed: 'troll' },
  mekajiki: { hint: '白天在很深的地方，只有半夜會浮上來追會發光的東西', when: '深夜 22–04・深水', time: 'night', items: ['glowjig', 'squid'] },
  megamouth: { hint: '最深的夜、潮水流動的時候，會發光的東西也許能引牠來', when: '深夜 22–04 而且漂流潮（每小時整點後 20 分鐘）・深水', time: 'night', items: ['glowjig'], only: true },
  // 2026-12-01 白天傳說／巨物（t2211u）
  nanyouhata: { hint: '白天的蚵棚或海上那座馬桶旁，貼底慢動或會反光的東西會引來有斑點的魚', when: '白天 07–17・蚵棚附近或壽島馬桶（不能在深水、不能拖釣）', time: 'day', items: ['tairubber', 'soft', 'slowjig', 'sunjig', 'shrimp'], speed: 'no' },
  hiramasa: { hint: '大白天的外海，金色的魚會跟著船後會游的假魚走', when: '白天 08–16・深水・坐船拖釣', time: 'day', items: ['trollskirt', 'stickbait', 'flyfish'], speed: 'troll' },
  amadai: { hint: '白天很深的海底，方頭的魚只看貼底慢慢動的東西', when: '白天 07–17・深水・不能拖釣', time: 'day', items: ['tairubber', 'worm', 'shrimp'], speed: 'no' },
  ishidai: { hint: '白天碼頭邊或海上那座馬桶旁，寬黑帶的魚在找貼底爬的軟餌', when: '白天 07–17・碼頭邊或壽島馬桶（不能在深水、不能拖釣）', time: 'day', items: ['worm', 'soft', 'tairubber', 'oyster'], speed: 'no' },
  akafude: { hint: '白天潮水流動時，深水底層會反光的鐵板能引出暗紅色的魚', when: '白天 08–16 而且漂流潮（每小時整點後 20 分鐘）・深水・不能拖釣', time: 'day', items: ['sunjig', 'slowjig', 'tairubber', 'mackerel'], speed: 'no' },
  aozame: { hint: '白天船開得夠快，鐵青背的大鯊魚才追得上船後逃命、會飛的小魚', when: '白天 08–16・深水・坐船拖釣，船速要開到拖釣最快的那一段', time: 'day', items: ['flyfish', 'trollskirt'], speed: 'fast' },
  yoshikiri: { hint: '白天潮水流動的外海，亮藍色的細長鯊魚跟在船後', when: '白天 07–17 而且漂流潮（每小時整點後 20 分鐘）・深水・坐船拖釣', time: 'day', items: ['trollskirt', 'flyfish'], speed: 'troll' },
  kue: { hint: '白天潮水流動時，深水底層會反光的鐵板或大塊魚肉，能引出尾柄有黑帶的巨大石斑', when: '白天 08–16 而且漂流潮（每小時整點後 20 分鐘）・深水・不能拖釣', time: 'day', items: ['sunjig', 'slowjig', 'tairubber', 'mackerel'], speed: 'no' },
  ushizame: { hint: '白天潮水來到港邊淺水時，整條魚的血味會把吻短的大鯊魚引進來', when: '白天 07–17 而且漂流潮（每小時整點後 20 分鐘）・碼頭邊或壽島馬桶（不能在深水）', time: 'day', items: ['mackerel', 'stickbait', 'sunjig'] },
  shirowani: { hint: '白天海上那座馬桶旁，長牙外露的鯊魚會咬整條魚，也會追會反光的鐵板', when: '白天 08–16・壽島馬桶（不能拖釣）', time: 'day', items: ['mackerel', 'sunjig', 'slowjig'], speed: 'no' },
  // 2026-12-06 魚群湧現限定（伺服器 FishReq MinV=4）：時段不限，只有那一種魚群湧現的範圍內才有
  muroaji: { hint: '魚群湧現時才出現：「小魚群」裡成群的藍綠色小魚，搶著吃小蝦和會游的小假魚', when: '魚群湧現・「小魚群」範圍內（任何時段）', time: 'any', items: ['shrimp', 'oyster', 'minnow', 'vib'] },
  binnaga: { hint: '魚群湧現時才出現：「大魚覓食」裡追著小魚衝的長胸鰭鮪魚，愛咬會游、會閃的假魚', when: '魚群湧現・「大魚覓食」範圍內（任何時段）', time: 'any', items: ['minnow', 'vib', 'jig', 'stickbait', 'trollskirt', 'flyfish'] },
  kurotogari: { hint: '魚群湧現時才出現：「巨物出沒」裡繞著魚群打轉的灰色大鯊魚，聞到整條魚的血味就會過來', when: '魚群湧現・「巨物出沒」範圍內（任何時段）', time: 'any', items: ['mackerel', 'stickbait', 'trollskirt', 'flyfish', 'slowjig'] },
  // 2026-12-11 新魚種 20 種（伺服器 FishReq MinV=6）
  sabahii: { hint: '天剛亮的港邊和蚵棚旁，一群銀亮的魚在水面附近吃小蝦', when: '清晨 05–08・岸邊、碼頭或蚵棚附近（不能在深水）', time: 'day', items: ['shrimp', 'oyster'] },
  izumidai: { hint: '岸邊和沙洲旁，有一種什麼都吃的魚到處都是', when: '任何時段・岸邊、碼頭（不能在深水）或沙洲附近', time: 'any', items: ['oyster', 'shrimp', 'worm', 'squid', 'minnow', 'soft'] },
  saba: { hint: '白天離岸遠一點的開闊海面，成群的藍綠色魚在追小魚；小魚群湧現時更多', when: '白天 06–18・開闊海面（不在碼頭邊、蚵棚旁），或「小魚群」湧現範圍內（任何時段）', time: 'any', items: ['minnow', 'shrimp', 'vib', 'jig'] },
  mejina: { hint: '蚵棚和海上那座馬桶旁，暗色的魚在啃附著的海藻和蚵', when: '任何時段・蚵棚附近（不能在深水）或壽島馬桶', time: 'any', items: ['oyster', 'shrimp', 'worm'] },
  yariika: { hint: '夜裡離岸的海面，有半透明的東西被會抽動的頭足類假餌吸引', when: '晚上 19–05・離開碼頭邊（坐船或站遠一點拋）', time: 'night', items: ['squidjig', 'egi', 'squid'], only: true },
  kawahagi: { hint: '白天蚵棚底下，小嘴的魚很會偷吃貼底的蟲，浮標只會輕輕抖', when: '白天 07–17・蚵棚附近或壽島馬桶（不能拖釣）', time: 'day', items: ['worm', 'oyster', 'shrimp'], speed: 'no' },
  tobiuo: { hint: '白天潮水流動時，外面的海面上有東西貼著水面滑翔，愛追表層的假魚', when: '白天 06–18 而且漂流潮（每小時整點後 20 分鐘）・離開碼頭邊', time: 'day', items: ['popper', 'minnow', 'stickbait', 'flyfish'] },
  managatsuo: { hint: '夜裡很深的外海，扁扁亮亮的魚只肯慢慢吃小蝦和蟲', when: '晚上 19–05・深水・不能拖釣', time: 'night', items: ['shrimp', 'worm', 'squid'], speed: 'no' },
  budai: { hint: '白天海上那座馬桶旁的礁石，有彩色的魚用硬嘴喀喀啃著石頭，也會撿貼底的小蝦', when: '白天 07–17・壽島馬桶（不能拖釣）', time: 'day', items: ['shrimp', 'soft', 'worm'], speed: 'no' },
  akamanbou: { hint: '深夜最深的海裡，圓圓的紅色大魚被會發光的東西和魷魚吸引', when: '深夜 22–04・深水', time: 'night', items: ['glowjig', 'squid', 'squidjig'] },
  meganemochi: { hint: '大白天海上那座馬桶旁，額頭鼓起一塊的大魚慢慢游過礁石，會被貼底慢慢游的大假魚吸引', when: '白天 08–16・壽島馬桶（不能拖釣）', time: 'day', items: ['swimbait', 'soft', 'shrimp', 'tairubber'], speed: 'no' },
  tarpon: { hint: '夜裡潮水流動時，港邊有大魚躍出水面，鱗片像銀幣一樣反光', when: '晚上 19–05 而且漂流潮（每小時整點後 20 分鐘）・碼頭邊、蚵棚（不能在深水）或壽島馬桶、沙洲', time: 'night', items: ['swimbait', 'stickbait', 'minnow'] },
  sakatazame: { hint: '白天沙洲旁的沙底，一片像鏟子的扁影子貼著沙滑過去，後半身卻像鯊魚', when: '白天 06–18・沙洲附近', time: 'day', items: ['swimbait', 'mackerel', 'soft', 'worm'] },
  onikamasu: { hint: '魚群湧現時才出現：「大魚覓食」裡一身黑斑、滿口利牙的長條大魚，衝進魚群咬會游的大假魚', when: '魚群湧現・「大魚覓食」範圍內（任何時段）', time: 'any', items: ['swimbait', 'minnow', 'vib', 'stickbait'] },
  oumugai: { hint: '深夜最深的海底，有一個捲著殼的東西，只會慢慢浮上來找光', when: '深夜 22–04・深水・不能拖釣', time: 'night', items: ['glowjig'], only: true, speed: 'no' },
  hohojiro: { hint: '潮水流動時的外海，整條魚的血味會引來最有名的那條大鯊魚', when: '漂流潮（每小時整點後 20 分鐘）・深水', time: 'any', items: ['mackerel'], only: true },
  nokogiriei: { hint: '白天深水的沙底，有一支長長的鋸子在泥沙裡左右揮', when: '白天 06–18・深水・不能拖釣', time: 'day', items: ['slowjig', 'mackerel', 'swimbait'], speed: 'no' },
  sirakansu: { hint: '深夜潮水流動時，海上那座馬桶底下的深洞裡，長著四隻「腳」的古老大魚會被光和魷魚引出來', when: '深夜 22–04 而且漂流潮（每小時整點後 20 分鐘）・壽島馬桶・不能拖釣', time: 'night', items: ['glowjig', 'squid'], only: true, speed: 'no' },
  kagurazame: { hint: '夜裡的外海底層，眼睛會發綠光的大鯊魚聞到整條魚的血味才會上來', when: '晚上 19–05・深水・不能拖釣', time: 'night', items: ['mackerel', 'squid', 'swimbait'], only: true, speed: 'no' },
  mitsukurizame: { hint: '正中午最亮的時候，深水底下有一張會彈出來的嘴，在等抽動的頭足類假餌', when: '白天 10–14・深水・不能拖釣', time: 'day', items: ['squidjig', 'squid', 'swimbait'], speed: 'no' },
};
/** 釣過／到過對的時段地點：明確出沒條件 */
/** 依 FISH_REQ.speed 與共用船速常數自動產生；沒有船速條件就回 null */
export function fishSpeedLine(sp: string): string | null {
  const s = FISH_REQ[sp]?.speed;
  if (!s) return null;
  const n = (v: number) => v.toFixed(1);
  if (s === 'fast') return `船速：維持快拖 ${n(FISH.trollFastV)}–${n(FISH.trollMaxV)} 公尺／秒`;
  if (s === 'troll') return `船速：維持拖釣 ${n(FISH.trollMinV)}–${n(FISH.trollMaxV)} 公尺／秒`;
  return `船速：不要拖釣，停船或保持在 ${n(FISH.trollMinV)} 公尺／秒以下`;
}
export function fishReqLine(sp: string): string | null {
  const r = FISH_REQ[sp];
  if (!r) return null;
  const spd = fishSpeedLine(sp);
  return spd ? `出沒：${r.when}。${spd}` : `出沒：${r.when}`;
}

const nameOf = (id: string) => spOf(id)?.name ?? id;
/** 完整一行：「深水・可拖釣｜鰹魚、紅甘、嘉鱲、金梭魚；深水大物：黑鮪魚、浪人鰺」 */
export function itemHintLine(k: ItemKey): string {
  const h = ITEM_HINT[k];
  return `${h.how}｜${h.fish.map(nameOf).join('、')}${h.big ? `；${h.big}` : ''}`;
}
/** HTML（雜貨店卡片／換餌面板）：水層釣法一行（深藍粗體）＋目標魚一行 */
export function itemHintHtml(k: ItemKey, cls = 'fhHint'): string {
  const h = ITEM_HINT[k];
  return `<span class="${cls}"><b>${h.how}</b><span>目標：${h.fish.map(nameOf).join('、')}${h.big ? `；${h.big}` : ''}</span></span>`;
}

// ---------------- 圖鑑：出沒線索／推薦 ----------------
const CLUE: readonly [FishTag, string][] = [
  ['rack', '蚵棚附近'], ['float', '垂釣'], ['deep', '深水（離岸 35m+）'], ['bottom', '貼底'], ['surf', '表層'], ['pred', '愛追假魚'],
  ['troll', '拖釣'], ['night', '夜釣（晚上 18–05）'], ['squid', '頭足類假餌'],
];
/** 沒釣過的魚：出沒線索（只用伺服器標籤和稀有度，不寫魚名） */
export function fishClue(sp: string, seen = false): string {
  // 新魚種：第一段只給一句線索；到過對的時段地點（伺服器 seen）多給明確條件
  const rq = FISH_REQ[sp];
  if (rq) {
    if (!seen) return `線索：${rq.hint}`;
    const spd = fishSpeedLine(sp), d = directionOf(rq.items, rq.time);
    return `線索：${rq.hint}。${rq.when}。餌的方向：${[...d.secs, ...d.labels].join('・')}${rq.only ? '（只認這些）' : ''}${spd ? `。${spd}` : ''}`;
  }
  const tags = FISH_TAGS[sp] ?? []; const s = spOf(sp);
  const out = CLUE.filter(([t]) => tags.includes(t)).map(([, w]) => w);
  // 巨物（頭足類以外）：進階大物路亞讓巨物機率變高、對味權重也在那三支
  if (s && s.tier >= 3 && !tags.includes('squid')) out.push('進階大物路亞');
  return out.length ? `線索：${out.join('・')}` : '線索：到處都有機會';
}

/** 這條魚最對味的假魚（最多 n 個，照對味程度排；同分照雜貨店順序） */
export function fishBestLures(sp: string, n = 3): LureKey[] {
  return LURE_KEYS.map((k, i) => ({ k, i, x: itemScore(k, sp) }))
    // 夜光鐵板白天幾乎沒用：只推給夜釣標籤的魚；日光鐵板晚上幾乎沒用：不推給夜釣標籤的魚
    .filter(o => o.x >= 3 && (o.k !== 'glowjig' || hasTag(sp, 'night')) && (o.k !== 'sunjig' || !hasTag(sp, 'night')))
    .sort((a, b) => b.x - a.x || a.i - b.i)
    .slice(0, n).map(o => o.k);
}
/** 推薦用的垂釣餌：整尾鯖魚餌是大餌（小魚吞不下），只推給稀有以上的魚 */
const baitKeysFor = (sp: string): readonly BaitKey[] => (spOf(sp)?.tier ?? 0) >= 1 ? BAIT_KEYS : BAIT_KEYS.filter(k => k !== 'mackerel');
/** 這條魚最對味的垂釣餌（有對味的才列；全部一樣好就回傳全部） */
export function fishBestBaits(sp: string): BaitKey[] {
  // 不吃垂釣的傳說／巨物（沒有 float 標籤）就不推垂釣：只是標籤碰巧對到，實際很難
  if (!hasTag(sp, 'float') && (spOf(sp)?.tier ?? 0) >= 2) return [];
  const sc = baitKeysFor(sp).map(k => ({ k, x: itemScore(k, sp) })).filter(o => o.x >= 3);
  if (!sc.length) return [];
  const mx = Math.max(...sc.map(o => o.x));
  return sc.filter(o => o.x === mx).map(o => o.k);
}
/** 見過但還沒釣到：去掉餌方向的線索（圖鑑另外用標籤晶片畫方向） */
export function fishSeenClue(sp: string): string {
  const rq = FISH_REQ[sp];
  if (!rq) return fishClue(sp);
  const spd = fishSpeedLine(sp);
  return `線索：${rq.hint}。${rq.when}${spd ? `。${spd}` : ''}`;
}
/**
 * 釣過的魚：能釣到牠的餌（圖鑑列小圖示＋商品名）＋注記。
 * 新魚種＝伺服器 FishReq 的 Items；舊魚＝對味的假魚＋垂釣餌（吃垂釣的魚先列垂釣餌）。
 * notes：只吃這些（限定）、要拖釣／要快拖、不能拖釣、坐船拖釣更好。
 */
export function fishRecItems(sp: string): { items: ItemKey[]; notes: string[] } {
  const rq = FISH_REQ[sp];
  if (rq) {
    const notes: string[] = [];
    if (rq.only) notes.push('只吃這些');
    if (rq.speed === 'troll') notes.push('要拖釣');
    else if (rq.speed === 'fast') notes.push('要拖釣（快拖）');
    else if (rq.speed === 'no') notes.push('不能拖釣');
    return { items: [...rq.items], notes };
  }
  const lures = fishBestLures(sp), baits = fishBestBaits(sp);
  const items: ItemKey[] = hasTag(sp, 'float') ? [...baits, ...lures] : [...lures, ...baits];
  const notes: string[] = [];
  if (lures.some(k => (TROLL_LURES as readonly string[]).includes(k)) && hasTag(sp, 'troll')) notes.push('坐船拖釣更好');
  return { items, notes };
}
/** 釣過的魚：推薦假餌／餌料一行 */
export function fishRecLine(sp: string): string {
  const rq = FISH_REQ[sp];
  if (rq) return `推薦：${rq.items.map(k => ITEM_NAME[k]).join('、')}${rq.only ? '（只吃這些）' : ''}`;
  const lures = fishBestLures(sp), baits = fishBestBaits(sp);
  const parts: string[] = [];
  const bait = baits.length ? (baits.length === baitKeysFor(sp).length ? '垂釣什麼餌都行' : `垂釣用${baits.map(k => ITEM_NAME[k]).join('、')}`) : '';
  // 吃垂釣的魚（float）先寫垂釣
  if (bait && hasTag(sp, 'float')) parts.push(bait);
  if (lures.length) parts.push(lures.map(k => ITEM_NAME[k]).join('、'));
  if (bait && !hasTag(sp, 'float')) parts.push(bait);
  if (lures.some(k => (TROLL_LURES as readonly string[]).includes(k)) && hasTag(sp, 'troll')) parts.push('坐船拖釣更好');
  return parts.length ? `推薦：${parts.join('；')}` : '推薦：什麼餌都可能';
}

/** 給測試／檢查：雜貨店假魚順序（跟 FISH.lures 同） */
export const HINT_LURE_ORDER = FISH.lures.map(l => l.k);
