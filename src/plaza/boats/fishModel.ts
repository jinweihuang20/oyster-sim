/**
 * 魚類圖鑑的 3D 魚模型（程式產生、低面數、平面著色）：每種魚一個 BufferGeometry（頂點色），一個 mesh＝一個 draw call。
 * 外形照真實魚的資料做（體高／側扁、背鰭幾段、尾鰭叉形／新月形／圓形、斑紋顏色），參考：
 * FishBase、Fishes of Australia、FAO 物種表、臺灣生命大百科、Florida Museum Discover Fishes 等。
 * 座標：頭朝 +x、背朝 +y、總長正規化成 1（中心在原點）。只用 three 的 BufferGeometry，不碰 WebGL（可以在測試裡跑）。
 */
import * as THREE from 'three';
import hanguoyuImg from '../../assets/hanguoyu.jpg';
import hanguoyuKtx2 from '../../assets/hanguoyu.ktx2';
import { loadGameTextureAsync } from '../../world/loadTex';
import { matchMediaCoarse } from '../../world/texDevice';

export type FishSpInfo = { id: string; name: string; tier: number };
/** 跟伺服器 PlazaWorld.FishTable 同順序 */
export const FISH_SPECIES: readonly FishSpInfo[] = [
  { id: 'kurodai', name: '黑鯛', tier: 0 }, { id: 'kisu', name: '沙梭', tier: 0 }, { id: 'aigo', name: '臭肚魚', tier: 0 },
  { id: 'aji', name: '竹莢魚', tier: 0 }, { id: 'hata', name: '小石斑', tier: 0 }, { id: 'isaki', name: '黃雞魚', tier: 0 },
  { id: 'tachiuo', name: '白帶魚', tier: 1 }, { id: 'suzuki', name: '鱸魚', tier: 1 }, { id: 'katsuo', name: '鰹魚', tier: 1 },
  { id: 'kanpachi', name: '紅甘', tier: 1 }, { id: 'torahata', name: '虎斑', tier: 1 }, { id: 'shiira', name: '鬼頭刀', tier: 1 },
  { id: 'gt', name: '浪人鰺', tier: 2 }, { id: 'tamakai', name: '龍膽石斑', tier: 2 }, { id: 'kajiki', name: '雨傘旗魚', tier: 2 }, { id: 'maguro', name: '黑鮪魚', tier: 2 },
  // 進階大物路亞（只能往後加，舊存檔照 id 對）
  { id: 'sawara', name: '土魠魚', tier: 1 }, { id: 'sugi', name: '海鱺', tier: 1 }, { id: 'aoriika', name: '大軟絲', tier: 1 }, { id: 'kouika', name: '花枝', tier: 1 },
  { id: 'kurokajiki', name: '黑皮旗魚', tier: 2 }, { id: 'mebachi', name: '大目鮪', tier: 2 },
  { id: 'shumoku', name: '雙髻鯊', tier: 3 }, { id: 'manbou', name: '翻車魚', tier: 3 },
  { id: 'hanguoyu', name: '韓國魚', tier: 0 },
  // 2026-11 新魚種（接在韓國魚後面）
  { id: 'madai', name: '嘉鱲', tier: 0 }, { id: 'bora', name: '烏魚', tier: 0 }, { id: 'fugu', name: '河豚', tier: 0 },
  { id: 'akahata', name: '紅鰷', tier: 1 }, { id: 'hirame', name: '比目魚', tier: 1 }, { id: 'kamasu', name: '金梭魚', tier: 1 }, { id: 'tako', name: '章魚', tier: 1 },
  { id: 'ei', name: '魟魚', tier: 2 }, { id: 'ryugu', name: '皇帶魚', tier: 2 },
  { id: 'manta', name: '鬼蝠魟', tier: 3 }, { id: 'jinbei', name: '鯨鯊', tier: 3 }, { id: 'daiouika', name: '大王烏賊', tier: 3 },
  // 2026-11-30 新魚種 15 種（t2179u）：每種都有出現條件（伺服器 FishReq），不符合就釣不到
  { id: 'tsubame', name: '午仔魚', tier: 0 }, { id: 'kurohoshi', name: '金錢魚', tier: 0 },
  { id: 'gomafuedai', name: '紅槽', tier: 1 }, { id: 'hamo', name: '海鰻', tier: 1 }, { id: 'nodoguro', name: '紅喉', tier: 1 },
  { id: 'barramundi', name: '金目鱸', tier: 2 }, { id: 'karasumi', name: '烏金', tier: 2 }, { id: 'kihada', name: '黃鰭鮪', tier: 2 },
  { id: 'wahoo', name: '煙仔虎', tier: 2 }, { id: 'gusoku', name: '大王具足蟲', tier: 2 },
  { id: 'itachizame', name: '虎鯊', tier: 3 }, { id: 'nitari', name: '長尾鯊', tier: 3 }, { id: 'shirokajiki', name: '立翅旗魚', tier: 3 },
  { id: 'mekajiki', name: '劍旗魚', tier: 3 }, { id: 'megamouth', name: '巨口鯊', tier: 3 },
  // 2026-12-01 白天傳說／巨物 10 種（t2211u）：每種都有出現條件（伺服器 FishReq MinV=3）
  { id: 'nanyouhata', name: '東星斑', tier: 2 }, { id: 'hiramasa', name: '青甘', tier: 2 }, { id: 'amadai', name: '馬頭魚', tier: 2 },
  { id: 'ishidai', name: '石鯛', tier: 2 }, { id: 'akafude', name: '赤筆', tier: 2 },
  { id: 'aozame', name: '灰鯖鯊', tier: 3 }, { id: 'yoshikiri', name: '大青鯊', tier: 3 }, { id: 'kue', name: '鞍帶石斑', tier: 3 },
  { id: 'ushizame', name: '公牛鯊', tier: 3 }, { id: 'shirowani', name: '錐齒鯊', tier: 3 },
  // 2026-12-06 魚群湧現限定 3 種（伺服器 FishReq MinV=4）：只在對應那一種湧現範圍內
  { id: 'muroaji', name: '四破', tier: 0 }, { id: 'binnaga', name: '長鰭鮪', tier: 2 }, { id: 'kurotogari', name: '絲鯊', tier: 3 },
  // 2026-12-11 新魚種 20 種（伺服器 FishReq MinV=6）
  { id: 'sabahii', name: '虱目魚', tier: 0 }, { id: 'izumidai', name: '吳郭魚', tier: 0 }, { id: 'saba', name: '青花魚', tier: 0 }, { id: 'mejina', name: '黑毛', tier: 0 },
  { id: 'yariika', name: '透抽', tier: 1 }, { id: 'kawahagi', name: '剝皮魚', tier: 1 }, { id: 'tobiuo', name: '飛魚', tier: 1 },
  { id: 'managatsuo', name: '白鯧', tier: 1 }, { id: 'budai', name: '鸚哥魚', tier: 1 },
  { id: 'akamanbou', name: '月魚', tier: 2 }, { id: 'meganemochi', name: '蘇眉', tier: 2 }, { id: 'tarpon', name: '大眼海鰱', tier: 2 },
  { id: 'sakatazame', name: '犁頭鰩', tier: 2 }, { id: 'onikamasu', name: '大魣', tier: 2 }, { id: 'oumugai', name: '鸚鵡螺', tier: 2 },
  { id: 'hohojiro', name: '大白鯊', tier: 3 }, { id: 'nokogiriei', name: '鋸鰩', tier: 3 }, { id: 'sirakansu', name: '腔棘魚', tier: 3 },
  { id: 'kagurazame', name: '六鰓鯊', tier: 3 }, { id: 'mitsukurizame', name: '哥布林鯊', tier: 3 },
];
/** 稀有度名稱（0 普通、1 稀有、2 傳說、3 巨物） */
export const FISH_TIER = ['普通', '稀有', '傳說', '巨物'] as const;

/** 圖鑑說明（只寫外觀，不寫在哪裡釣、用什麼餌） */
export const FISH_DESC: Record<string, string> = {
  kurodai: '身體高、側扁，灰黑帶銀光，有幾條淡淡的暗色橫帶；鰓蓋上角一個黑點，胸鰭橘黃。',
  kisu: '細長近圓筒形、尖嘴，沙黃色背、白肚子；兩個背鰭，尾鰭邊緣偏暗。',
  aigo: '橢圓側扁、小嘴，橄欖褐色布滿淡藍白色小點；背鰭和臀鰭的硬棘有毒。',
  aji: '紡錘形，灰藍背、銀白肚；側線上一整排稜鱗，鰓蓋有黑斑，尾鰭黃色深叉。',
  hata: '身體粗壯、大嘴，灰褐底色布滿橘褐色小點，身上 5 條斜斜的暗色橫帶；尾鰭圓。',
  isaki: '長橢圓形，橄欖褐背、銀色肚，身體上半有 3 條縱帶（年輕時最明顯）；尾鰭叉形。',
  tachiuo: '像一條銀色緞帶，沒有尾鰭，尾巴尖細；背鰭從頭一路長到尾，嘴裡有利牙。',
  suzuki: '修長、下巴突出，暗銀色背、白肚；上半身散著黑色小圓點（七星鱸），兩個背鰭。',
  katsuo: '魚雷形，深藍紫色背、銀色肚子上 4～6 條黑色縱紋；背鰭後面一排小離鰭，尾鰭新月形。',
  kanpachi: '修長，藍灰背、銀白肚，身體中間一條琥珀色縱帶，從嘴經過眼睛有一條斜斜的暗帶。',
  torahata: '粗壯、大嘴，淡黃褐色布滿褐色小點，加上 5 列不規則的深褐色大斑塊；尾柄上有黑色鞍斑。',
  shiira: '額頭陡直（公魚更明顯），背鰭從頭一路到尾；藍綠色背、金黃色身體、散著藍色小點，尾鰭深叉。',
  gt: '身體高、頭部輪廓陡，銀灰到幾乎全黑；側線後段有粗大稜鱗，鐮刀形背鰭臀鰭、深叉尾。',
  tamakai: '石斑裡最大的一種，深灰褐色帶淡黃斑塊，鰭是黃色帶黑點；大嘴、圓尾。',
  kajiki: '長長的尖嘴，背上一片像傘的大帆（深藍帶黑點）；深藍背、銀白肚，身上一條條淺藍點組成的直紋。',
  maguro: '巨大魚雷形，黑藍色背、銀灰色肚；背鰭和臀鰭後面一排黃色小離鰭，胸鰭短，新月形尾鰭。',
  sawara: '細長的流線身形、尖頭利牙，銀藍色身體側面有一條條波浪狀的暗色直紋；背鰭和臀鰭後面一排小離鰭，尾鰭深叉。',
  sugi: '修長的魚雷形，頭又寬又扁；深褐色身體上兩條淡色縱帶從嘴邊一路延伸到尾巴，第一背鰭是一排短短的硬棘，尾鰭新月形。',
  aoriika: '半透明的米色到琥珀色外套膜，兩側長長的鰭從頭到尾連成一圈、會像裙擺一樣波動；大眼睛，8 隻腕和 2 隻長觸腕拖在後面。',
  kouika: '外套膜是寬寬的橢圓形，背上深褐色和白色交錯成斑馬紋；邊緣一圈皺皺的窄鰭，腕比較短，兩隻觸腕末端像小槳。',
  kurokajiki: '旗魚裡最壯碩的一種：長而粗的尖嘴，背鰭短而尖（沒有大帆）；鈷藍色背、銀白肚，身上一條條淡藍直紋，巨大新月形尾鰭。',
  mebachi: '身體又高又圓的鮪魚，眼睛特別大，胸鰭長長的延伸到背鰭後方；深藍背、銀白肚，黃色小離鰭鑲黑邊，新月形尾鰭。',
  shumoku: '頭部往兩側伸成 T 字形的槌頭，眼睛長在兩端；高高的鐮刀形第一背鰭，尾鰭上葉特別長；石板灰色背、白色肚子。',
  manbou: '像一個巨大的扁圓盤，沒有正常的尾巴，只有一圈波浪狀的舵鰭；背鰭和臀鰭又高又尖、上下對稱，皮膚銀灰帶斑駁花紋。',
  hanguoyu: '我跟你聊的是大海，你在跟我聊漱口杯？',
  madai: '身體高、側扁，背部高高拱起；全身粉紅帶玫瑰紅，身上散著一顆顆閃著藍光的小點，尾鰭叉形、邊緣偏暗。',
  bora: '流線的魚雷形，頭又寬又扁；背部暗灰、身體銀灰，側面有幾條淡淡的暗色縱紋；兩個小背鰭前後分得很開，尾鰭叉形。',
  fugu: '鼓起來像一顆圓滾滾的刺球：背上橄欖褐色帶深色斑點，肚子雪白鼓脹；胸鰭和尾鰭都小小的，眼睛圓亮。',
  akahata: '粗壯的石斑體形、大嘴，全身鮮豔的朱紅到珊瑚紅，身上幾條淡淡的暗色橫帶；鰭的邊緣鑲黃，尾鰭圓。',
  hirame: '扁平的橢圓形，像一片葉子；兩隻眼睛都長在朝上的那一面，上面是沙褐色帶深淺斑點，底下雪白；背鰭和臀鰭沿著身體邊緣圍成一圈。',
  kamasu: '又細又長的銀色身體，尖頭、下巴突出、滿口利牙；背上一排斜斜的暗色 V 字橫紋，兩個背鰭分得很開，尾鰭深叉。',
  tako: '圓鼓鼓的紅褐色頭部（其實是外套膜），皮膚帶淺色小斑點；8 隻長長的腕往四周彎曲散開，腕下一排排吸盤。',
  ei: '寬大的菱形扁平身體，胸鰭像兩片翅膀；背面石板褐色帶深色斑點，腹面淡白；後面拖著一條像鞭子的細長尾巴，尾上有一根硬棘。',
  ryugu: '銀色緞帶般超長的身體；頭上豎著一束鮮紅色的冠鬣，紅色背鰭從頭一路延伸到尾，腹鰭也是又細又長的紅色。',
  manta: '巨大的菱形雙翼，深藍到黑色的背上有兩塊白色肩斑，腹面雪白；頭前面伸出兩片像角的頭鰭，後面拖著細細的鞭尾。',
  jinbei: '巨大的鯊魚，頭又寬又扁、大嘴長在最前面；深石板藍的背上布滿淡白色斑點和格狀條紋，背鰭高聳，新月形大尾鰭。',
  daiouika: '巨大的烏賊，紅到橘紅色的魚雷形外套膜，尾端兩片大大的側鰭；眼睛又大又黑，8 隻粗壯的腕，加上 2 隻特別長的觸腕。',
  tsubame: '銀白色的修長身體，吻端圓鈍半透明、嘴長在下方；胸鰭下面有四根游離的長鬚，尾鰭又大又深叉。',
  kurohoshi: '圓盤一樣的側扁身體，綠褐到銀色，全身散著大大小小的黑色圓點；背鰭前半是一排硬棘。',
  gomafuedai: '粗壯的笛鯛體形，古銅到紅褐色，鰭帶一點橘紅；嘴大、有一對犬齒，尾鰭後緣微凹。',
  hamo: '又粗又長的圓筒形身體，灰褐色背、銀白肚子；背鰭和臀鰭一路連到尾端，嘴巴很大、牙齒尖利。',
  nodoguro: '小小的身體、眼睛特別大，背是鮮豔的玫瑰紅，肚子銀粉色；張開嘴才看得到喉嚨裡一片黑。',
  barramundi: '修長的鱸形身體，銀灰色、頭的輪廓微微內凹；眼睛在光下會反出紅金色，尾鰭圓圓的。',
  karasumi: '帶卵的大烏魚，身體比平常更圓更飽，銀灰色的腹部透出淡淡金黃，兩個背鰭分得很開。',
  kihada: '魚雷形的鮪魚，深藍背、銀白肚，身體中間一條金黃色縱帶；第二背鰭和臀鰭又長又黃，像鐮刀一樣。',
  wahoo: '細長的魚雷形、尖嘴像鳥喙，鋼藍色的背上有一條條鈷藍色的直紋；背鰭又長又低，後面一排小離鰭。',
  gusoku: '扁平橢圓的身體，淡紫灰色的硬殼一節一節排列；大大的複眼長在頭兩側，尾端是一片寬扇形的尾節。',
  itachizame: '粗壯的大鯊魚，鈍圓的短吻，灰褐色背上一條條深色的橫紋（年輕時最明顯），肚子白色，尾鰭上葉長。',
  nitari: '流線形的鯊魚，藍紫灰色背、白肚、眼睛很大；尾鰭上葉長得跟身體差不多長，像一條鞭子。',
  shirokajiki: '最壯碩的旗魚，粗短的尖嘴，石板灰到銀白色；胸鰭硬硬的向外撐開、收不起來，背鰭低而短。',
  mekajiki: '又長又扁的劍狀上顎，深褐紫色的背、淡色肚子；高高的新月形背鰭、大眼睛，沒有腹鰭，尾柄上有一條稜。',
  megamouth: '巨大的鯊魚，圓鈍的大頭、嘴巴又寬又大，嘴唇內側一圈銀白色；身體深褐灰色、肚子淡色，尾鰭上葉長。',
  nanyouhata: '鮮紅的底色上布滿一圈圈藍色的環狀斑點，像豹紋；身體側扁，尾鰭新月形。',
  hiramasa: '流線的身體，背青藍色、側面有一條金色縱帶，尾鰭深叉、邊緣帶黃。',
  amadai: '頭部方正略扁、眼睛很大，身體淺粉肉色，背鰭又長又軟。',
  ishidai: '灰白的身體上有幾條寬寬的黑色斜帶，嘴唇厚實，尾鰭微凹。',
  akafude: '通體暗紅色，側線上有一道更深的縱帶，嘴裡有明顯的犬齒，尾鰭微凹。',
  aozame: '流線的魚雷形鯊魚，背鐵青色、肚子雪白，尾鰭新月形，牙齒細長。',
  yoshikiri: '細長的鯊魚，背深藍色、側面亮藍，胸鰭又長又尖，吻部尖細。',
  kue: '身軀粗短，滿布不規則的深色斑塊，尾柄上有一條明顯的鞍狀黑帶，嘴巴很大。',
  ushizame: '粗壯的鯊魚，吻短而鈍，背灰褐色、眼睛很小，第一背鰭又高又尖。',
  shirowani: '額頭後斜，即使閉上嘴也有長牙向外露出，青銅灰色的身上帶銹色斑點，兩枚背鰭大小接近。',
  muroaji: '細長近圓筒的紡錘形，藍綠色背、銀白肚子；鰓蓋上緣一個小黑點，背鰭和臀鰭後面各拖著一枚小小的離鰭，尾鰭深叉。',
  binnaga: '魚雷形的鮪魚，胸鰭特別長，一直長到第二背鰭後面；深藍背、銀白肚，背鰭後面一排小離鰭，尾鰭後緣有一道白邊。',
  kurotogari: '細長流線的鯊魚，背是帶一點銅色的深灰、肚子白；吻部圓長，胸鰭又長又窄，第二背鰭很小、後端拖著一條長尖角，皮膚摸起來滑得像絲。',
  sabahii: '修長的紡錘形，全身亮銀色、背偏青灰；嘴小小的沒有牙，眼睛蓋著一層透明的脂眼瞼，尾鰭又大又深叉。',
  izumidai: '側扁的橢圓身體，灰褐到橄欖色，身上幾條淡淡的暗色橫帶；背鰭前半是一排硬棘，尾鰭和背鰭後段帶紅邊。',
  saba: '紡錘形，藍綠色的背上布滿黑色波浪斑紋，肚子銀白；兩個背鰭分得很開，後面一排小離鰭，尾鰭深叉。',
  mejina: '橢圓側扁的身體，全身黑藍到灰黑色，眼睛帶一點藍綠；嘴小，尾鰭寬大、後緣微凹。',
  yariika: '細長的半透明外套膜，像一支槍頭，尾端兩片菱形的鰭；身上布滿紅褐色小色點，觸腕細長。',
  kawahagi: '側扁的菱形身體，嘴尖尖小小的；頭頂一根可以豎起來的硬棘，皮膚粗糙像砂紙，灰褐色帶深色斑點。',
  tobiuo: '細長的魚雷形，背深藍、肚子銀白；胸鰭大到像一對翅膀，尾鰭下葉比上葉長。',
  managatsuo: '扁圓像一片銀盤，全身閃著淡淡的銀灰色；嘴小、頭圓，背鰭和臀鰭像鐮刀，尾鰭深叉、下葉較長。',
  budai: '粗壯的長橢圓身體，藍綠色鑲著粉紅色的鱗片邊；牙齒合成一片像鸚鵡嘴的硬喙，尾鰭新月形。',
  akamanbou: '又圓又扁的大圓盤，鐵灰藍的身上散著白色小點；嘴、眼圈和所有的鰭都是鮮豔的朱紅色。',
  meganemochi: '巨大的隆頭魚，額頭隨年紀鼓成一大塊；藍綠色的身上布滿細細的波浪紋，眼睛後面兩條深色線，厚唇。',
  tarpon: '修長的大魚，全身覆蓋一片片像銀幣一樣大的鱗片；嘴往上翹，背鰭最後一根軟條拉得又細又長。',
  sakatazame: '前半身像一片扁平的鏟子，後半身卻是鯊魚的樣子；沙褐色的背上散著白色小點，兩個背鰭又高又尖。',
  onikamasu: '巨大版的金梭魚，細長的銀灰身體上散著黑色斑點，尾巴附近有一排斜紋；下巴突出、滿口利牙。',
  oumugai: '一個捲成圓盤的殼，乳白色底上一條條橘褐色的火焰紋；殼口伸出一圈短短的觸手和一片肉質的頭罩。',
  hohojiro: '巨大粗壯的魚雷形鯊魚，背灰、肚子雪白，兩色分界清楚；尖錐形的吻，三角形的鋸齒利牙，新月形尾鰭。',
  nokogiriei: '扁平修長的鰩，頭前面伸出一支長長的扁平鋸子，兩側一排排利齒；背上兩個高聳的背鰭，像鯊魚一樣的尾巴。',
  sirakansu: '粗壯的古老魚類，深藍到藍黑色的身上散著白色斑塊；胸鰭和腹鰭長在肉質的柄上像四隻腳，尾鰭中間多一小片。',
  kagurazame: '粗壯的大鯊魚，背褐灰、眼睛螢光綠；兩側各有六道鰓裂，只有一個靠近尾巴的背鰭，尾鰭上葉很長。',
  mitsukurizame: '粉紅色的鬆軟身體，額頭伸出一片又長又扁的吻；嘴巴能整個往前彈出，露出一排排細長的尖牙，尾鰭上葉很長。',
};

/** 用照片顯示的魚（不建 3D 模型）；Vite 會把路徑編成對應 base（正式／預覽）的 URL */
export const FISH_PHOTO: Readonly<Record<string, string>> = { hanguoyu: hanguoyuImg };
/** 同圖 KTX2（Basis）：GPU 保持壓縮，手機少 VRAM／頻寬 */
export const FISH_PHOTO_KTX2: Readonly<Record<string, string>> = { hanguoyu: hanguoyuKtx2 };
export const isPhotoFish = (id: string) => !!FISH_PHOTO[id];

type Prof = readonly (readonly [number, number, number, number?])[]; // [t, 半高, 半寬, 中心 y]
type Fin = { t0: number; t1: number; h: number; shape: 'spiny' | 'soft' | 'falcate' | 'sail' | 'low' | 'ribbon'; col: number; spots?: number };
type Tail = {
  kind: 'fork' | 'lunate' | 'round' | 'trunc' | 'shark' | 'clavus' | 'thresher' | 'triple' | 'none'; len: number; span: number; col: number; edge?: number;
  /** 水平的尾鰭（比目魚這種平躺的魚） */ flat?: boolean;
  /** 叉尾下葉的長度倍數（飛魚、白鯧下葉比較長） */ lowerLobe?: number;
};
/** 扇形的成對大鰭（飛魚的翅膀）：從身體 (t, v) 往後、往外張開 */
type FanFin = { t: number; v: number; len: number; col: number; ray: number; /** 往上翹多少（0＝水平張開） */ tilt: number; /** 張開的角度範圍（0＝貼著往後、1.57＝正側面） */ open: [number, number] };
/** 肉質柄鰭（腔棘魚）：先長出一段肉柄，末端再接一片槳形鰭；paired＝左右成對，否則長在背／腹中線 */
type LobeFin = { t: number; v: number; len: number; col: number; flesh: number; paired: boolean };
type Paint = (t: number, v: number, r: number) => number;
type Spec = {
  /** 尾鰭佔全長多少 */
  tailLen: number;
  prof: Prof;
  dorsal: Fin[]; anal: Fin[];
  pect: { t: number; len: number; col: number; v?: number }; pelv?: { t: number; len: number; col: number };
  tail: Tail;
  eye: { t: number; v: number; r: number; iris: number };
  paint: Paint;
  finlets?: { n: number; col: number };
  bill?: number;
  /** 尖嘴粗細（預設 0.008） */
  billW?: number;
  /** 稜鱗線（側線後段的硬鱗）顏色 */
  scutes?: number;
  /** 頭足類的側鰭（水平、左右各一片）：ruffle＝邊緣波浪數 */
  sideFin?: { t0: number; t1: number; w: number; col: number; edge?: number; ruffle?: number; oval?: boolean; /** 菱形鰭（透抽）：最寬處在鰭長的哪裡（0～1） */ rhomb?: number };
  /** 頭足類的腕（n 隻）＋2 隻觸腕（從身體尾端往後拖；tent 0＝沒有觸腕）；spread＝腕往四周散開多少（章魚）、seg＝每隻幾段 */
  arms?: { n: number; len: number; tent: number; col: number; tip: number; th: number; spread?: number; seg?: number };
  /** 河豚的刺：在 t0～t1 之間隨機長 n 根小錐 */
  spikes?: { n: number; len: number; col: number; t0: number; t1: number };
  /** 鬼蝠魟的頭鰭：頭前面兩片往前伸的角 */
  horns?: { len: number; col: number };
  /** 雙髻鯊的槌頭（T 字形頭）：半寬、前後長度；眼睛畫在兩端 */
  hammer?: { span: number; len: number; col: number; under: number };
  /** 大王具足蟲的腳：身體底下左右各 n 隻往外撐的細腳 */
  legs?: { n: number; len: number; col: number };
  /** 外露的牙：從吻端往前斜出（錐齒鯊、赤筆的犬齒）；t／y＝牙根在身體哪裡（預設吻端） */
  teeth?: { n: number; len: number; col: number; t?: number; y?: number };
  /** 扇形大鰭（飛魚的胸鰭、腹鰭） */
  fans?: FanFin[];
  /** 鸚哥魚的鳥喙：吻端上下兩片癒合的齒板 */
  beak?: number;
  /** 肉質柄鰭（腔棘魚） */
  lobes?: LobeFin[];
  /** 往前伸的扁平吻：鋸鰩的鋸子（teeth＝每邊幾顆齒）、哥布林鯊的刀形吻；y＝從頭的哪個高度伸出（身體半高的倍數） */
  rostrum?: { len: number; w0: number; w1: number; th: number; col: number; under: number; y: number; teeth?: number; tooth?: number };
  /** 鸚鵡螺的螺旋殼：(x, y) 是螺旋中心（未正規化的座標），r＝殼口那一圈的半徑，grow＝每轉一圈放大幾倍 */
  shell?: { x: number; y: number; r: number; grow: number; turns: number; end: number; width: number; col: number; stripe: number; inner: number };
};

// ---------- 顏色小工具 ----------
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
function mix(a: number, b: number, k: number) { _c1.setHex(a); _c2.setHex(b); _c1.lerp(_c2, Math.max(0, Math.min(1, k))); return _c1.getHex(); }
const ss = (e0: number, e1: number, x: number) => { const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
/** 背深肚淺 */
const shade = (back: number, belly: number, split = 0, blend = 0.35) => (v: number) => mix(belly, back, ss(split - blend, split + blend, v));
/** 穩定亂數（同一點同一值） */
function hash(a: number, b: number, c = 0) { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** 斑點：(t,v) 切格子，每格一個隨機圓心 */
function spot(t: number, v: number, st: number, sv: number, r: number, seed = 1) {
  const gi = Math.floor(t / st), gj = Math.floor((v + 1) / sv);
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
    const i = gi + di, j = gj + dj;
    const cx = (i + hash(i, j, seed)) * st, cy = (j + hash(j, i, seed + 7)) * sv - 1;
    const dx = (t - cx) / st, dy = (v - cy) / sv;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

// ---------- 各魚種 ----------
const S: Record<string, Spec> = {
  // 黑鯛：體高側扁、背隆起；灰黑銀光＋淡暗橫帶；鰓蓋上角黑點；胸鰭橘黃、其他鰭暗灰；背鰭單一硬棘長；尾叉形
  kurodai: {
    tailLen: 0.2, prof: [[0, 0.006, 0.004, 0.0], [0.08, 0.08, 0.03, 0.01], [0.3, 0.2, 0.06, 0.02], [0.55, 0.17, 0.05, 0.0], [0.85, 0.07, 0.025, 0.0], [1, 0.045, 0.015, 0]],
    dorsal: [{ t0: 0.24, t1: 0.82, h: 0.1, shape: 'spiny', col: 0x4a4e55 }], anal: [{ t0: 0.6, t1: 0.82, h: 0.08, shape: 'soft', col: 0x5a5e66 }],
    pect: { t: 0.27, len: 0.2, col: 0xe09a3a }, pelv: { t: 0.32, len: 0.1, col: 0x4a4e55 },
    tail: { kind: 'fork', len: 0.2, span: 0.15, col: 0x4a4e55 }, eye: { t: 0.08, v: 0.35, r: 0.03, iris: 0xd8d0b0 },
    paint: (t, v) => {
      if (t > 0.15 && t < 0.19 && v > 0.45 && v < 0.75) return 0x111316; // 鰓蓋黑點
      let c = shade(0x30353d, 0xc8ccd2, -0.25, 0.4)(v);
      const bar = Math.sin((t - 0.18) * Math.PI * 2 / 0.11);
      if (t > 0.18 && t < 0.85 && v > -0.3 && bar > 0.55) c = mix(c, 0x1a1c20, 0.35);
      return c;
    },
  },
  // 沙梭：細長近圓筒、尖嘴；沙黃背白肚、體側淡藍縱帶；兩背鰭（第一短高、第二低長）；尾鰭微凹、邊緣暗
  kisu: {
    tailLen: 0.13, prof: [[0, 0.004, 0.004, -0.005], [0.1, 0.04, 0.035, 0], [0.35, 0.075, 0.065, 0], [0.7, 0.055, 0.045, 0], [1, 0.025, 0.018, 0]],
    dorsal: [{ t0: 0.3, t1: 0.44, h: 0.075, shape: 'spiny', col: 0xe6dcc4, spots: 0x8a6c4c }, { t0: 0.47, t1: 0.88, h: 0.04, shape: 'low', col: 0xece4d0 }],
    anal: [{ t0: 0.52, t1: 0.88, h: 0.035, shape: 'low', col: 0xf2ece0 }],
    pect: { t: 0.22, len: 0.1, col: 0xd8d0a8 }, pelv: { t: 0.32, len: 0.06, col: 0xf2ece0 },
    tail: { kind: 'trunc', len: 0.13, span: 0.08, col: 0xe2d8c0, edge: 0x6a5a48 }, eye: { t: 0.08, v: 0.3, r: 0.022, iris: 0xe8e0c8 },
    paint: (t, v) => { let c = shade(0xb4945e, 0xf2ede2, 0.05, 0.35)(v); if (Math.abs(v - 0.05) < 0.1 && t > 0.15) c = mix(c, 0x8aa4b8, 0.4); if (t < 0.2 && v > 0.4) c = mix(c, 0x7c6440, 0.4); return c; },
  },
  // 臭肚魚：橢圓側扁、小嘴鈍頭；橄欖褐到銀色，滿身淡藍白小點；側線起點下暗斑；背鰭臀鰭硬棘長
  aigo: {
    tailLen: 0.17, prof: [[0, 0.01, 0.006, -0.01], [0.07, 0.08, 0.03, 0.0], [0.3, 0.17, 0.05, 0.0], [0.6, 0.15, 0.045, 0.0], [0.88, 0.06, 0.02, 0], [1, 0.045, 0.014, 0]],
    dorsal: [{ t0: 0.18, t1: 0.88, h: 0.08, shape: 'spiny', col: 0x6a6a46 }], anal: [{ t0: 0.42, t1: 0.88, h: 0.07, shape: 'spiny', col: 0x7a7a5a }],
    pect: { t: 0.24, len: 0.13, col: 0x9a9a7a }, pelv: { t: 0.28, len: 0.08, col: 0x8a8a6a },
    tail: { kind: 'fork', len: 0.17, span: 0.13, col: 0x6a6a46 }, eye: { t: 0.1, v: 0.3, r: 0.028, iris: 0xd8c070 },
    paint: (t, v) => {
      let c = shade(0x5c5c34, 0xb8b8a4, -0.3, 0.45)(v);
      if (t > 0.2 && t < 0.28 && v > 0.2 && v < 0.5) return 0x2c2a1a;
      if (t > 0.06 && t < 0.95 && spot(t, v, 0.045, 0.16, 0.32, 3)) c = mix(c, 0xd6e6f0, 0.85);
      return c;
    },
  },
  // 竹莢魚：紡錘形；灰藍背銀白肚；鰓蓋黑斑；整排稜鱗；兩背鰭；尾鰭黃色深叉、尾柄細
  aji: {
    tailLen: 0.2, prof: [[0, 0.006, 0.005, -0.004], [0.1, 0.06, 0.04, 0], [0.35, 0.11, 0.06, 0], [0.7, 0.07, 0.04, 0], [1, 0.022, 0.016, 0]],
    dorsal: [{ t0: 0.3, t1: 0.43, h: 0.07, shape: 'spiny', col: 0x8a96a2 }, { t0: 0.46, t1: 0.92, h: 0.04, shape: 'low', col: 0x9aa6b2 }],
    anal: [{ t0: 0.54, t1: 0.92, h: 0.035, shape: 'low', col: 0xe8ecef }],
    pect: { t: 0.24, len: 0.18, col: 0x8a96a2 }, pelv: { t: 0.3, len: 0.07, col: 0xe8ecef },
    tail: { kind: 'fork', len: 0.2, span: 0.15, col: 0xe8c84a }, eye: { t: 0.08, v: 0.3, r: 0.034, iris: 0xe8e8e0 }, scutes: 0x9aa4ae,
    paint: (t, v) => { if (t > 0.16 && t < 0.2 && v > 0.4 && v < 0.7) return 0x101418; return shade(0x41618a, 0xe8ecf0, 0.15, 0.3)(v); },
  },
  // 小石斑（點帶石斑）：粗壯大嘴；灰褐底、橘褐小點；5 條斜暗帶往下分叉；背鰭連續；尾圓
  hata: {
    tailLen: 0.17, prof: [[0, 0.03, 0.02, -0.02], [0.07, 0.09, 0.07, 0], [0.3, 0.15, 0.09, 0.0], [0.65, 0.12, 0.07, 0.0], [1, 0.06, 0.03, 0]],
    dorsal: [{ t0: 0.28, t1: 0.85, h: 0.08, shape: 'spiny', col: 0x7a6a52, spots: 0xc06a2a }], anal: [{ t0: 0.62, t1: 0.85, h: 0.08, shape: 'soft', col: 0x7a6a52, spots: 0xc06a2a }],
    pect: { t: 0.25, len: 0.15, col: 0x8a7a62 }, pelv: { t: 0.29, len: 0.1, col: 0x6a5a44 },
    tail: { kind: 'round', len: 0.17, span: 0.1, col: 0x7a6a52 }, eye: { t: 0.09, v: 0.45, r: 0.027, iris: 0xc8a050 },
    paint: (t, v) => {
      let c = shade(0x847460, 0xe2d8c6, -0.4, 0.45)(v);
      const b = (t * 6.2 - v * 0.35) % 1;
      if (t > 0.18 && t < 0.95 && v > -0.55 && b > 0.0 && b < 0.22) c = mix(c, 0x4a3c2c, 0.55);
      if (spot(t, v, 0.04, 0.14, 0.3, 5)) c = mix(c, 0xc06a2a, 0.8);
      return c;
    },
  },
  // 黃雞魚：長橢圓；橄欖褐背、銀肚；上半 3 條縱帶；鰭灰褐帶黃；尾叉形
  isaki: {
    tailLen: 0.18, prof: [[0, 0.008, 0.006, -0.005], [0.1, 0.08, 0.045, 0], [0.35, 0.14, 0.065, 0.01], [0.7, 0.1, 0.05, 0], [1, 0.04, 0.02, 0]],
    dorsal: [{ t0: 0.28, t1: 0.85, h: 0.07, shape: 'spiny', col: 0x9a8e58 }], anal: [{ t0: 0.62, t1: 0.85, h: 0.06, shape: 'soft', col: 0xb0a060 }],
    pect: { t: 0.25, len: 0.15, col: 0xa89a5a }, pelv: { t: 0.3, len: 0.08, col: 0xb0a060 },
    tail: { kind: 'fork', len: 0.18, span: 0.13, col: 0x8a7e4a }, eye: { t: 0.09, v: 0.35, r: 0.028, iris: 0xd8d0b0 },
    paint: (t, v) => { let c = shade(0x56603e, 0xd6d8ce, -0.1, 0.4)(v); for (const s of [0.82, 0.5, 0.18]) if (Math.abs(v - s) < 0.08 && t > 0.08) c = mix(c, 0xc8a83a, 0.75); return c; },
  },
  // 白帶魚：緞帶形、沒有尾鰭、尾巴尖細；背鰭從頭到尾；銀色帶鋼藍
  tachiuo: {
    tailLen: 0, prof: [[0, 0.01, 0.004, -0.004], [0.04, 0.04, 0.012, 0], [0.12, 0.05, 0.014, 0], [0.5, 0.042, 0.012, 0], [0.85, 0.016, 0.006, 0], [1, 0.002, 0.002, 0]],
    dorsal: [{ t0: 0.06, t1: 0.97, h: 0.022, shape: 'ribbon', col: 0xe6e4c0 }], anal: [],
    pect: { t: 0.08, len: 0.04, col: 0xdde4ea }, tail: { kind: 'none', len: 0, span: 0, col: 0 },
    eye: { t: 0.025, v: 0.35, r: 0.012, iris: 0xe8e0a0 },
    paint: (t, v) => { if (t < 0.035 && v < 0.0 && v > -0.4) return 0x5a6068; return mix(0xd2dce6, 0xa8b8c8, ss(0.3, 0.9, v) + t * 0.2); },
  },
  // 鱸魚（七星鱸）：修長、下巴突出；暗銀背白肚；上半身黑色小圓點；兩背鰭；尾微叉
  suzuki: {
    tailLen: 0.17, prof: [[0, 0.008, 0.006, -0.01], [0.1, 0.07, 0.05, 0], [0.35, 0.12, 0.065, 0.01], [0.7, 0.085, 0.045, 0], [1, 0.04, 0.022, 0]],
    dorsal: [{ t0: 0.3, t1: 0.48, h: 0.08, shape: 'spiny', col: 0x5a6470, spots: 0x1a1c20 }, { t0: 0.52, t1: 0.74, h: 0.06, shape: 'soft', col: 0x6a7480 }],
    anal: [{ t0: 0.62, t1: 0.78, h: 0.05, shape: 'soft', col: 0xd0d6dc }],
    pect: { t: 0.24, len: 0.12, col: 0xb0b8c0 }, pelv: { t: 0.3, len: 0.08, col: 0xe0e4e8 },
    tail: { kind: 'fork', len: 0.17, span: 0.13, col: 0x5a6470 }, eye: { t: 0.09, v: 0.4, r: 0.025, iris: 0xd8d8c8 },
    paint: (t, v) => { let c = shade(0x4e5864, 0xe8ecf0, 0.0, 0.35)(v); if (v > 0.1 && t > 0.15 && t < 0.9 && spot(t, v, 0.05, 0.22, 0.24, 9)) c = 0x16181c; return c; },
  },
  // 鰹魚：魚雷形；深藍紫背、銀肚 4～6 條黑縱紋；第一背鰭、小第二背鰭、離鰭；尾新月形、尾柄細
  katsuo: {
    tailLen: 0.2, prof: [[0, 0.01, 0.008, -0.004], [0.1, 0.08, 0.065, 0], [0.35, 0.14, 0.11, 0], [0.7, 0.08, 0.06, 0], [0.95, 0.018, 0.022, 0], [1, 0.014, 0.02, 0]],
    dorsal: [{ t0: 0.28, t1: 0.45, h: 0.08, shape: 'spiny', col: 0x22284a }, { t0: 0.54, t1: 0.6, h: 0.05, shape: 'falcate', col: 0x2a3050 }],
    anal: [{ t0: 0.6, t1: 0.65, h: 0.04, shape: 'falcate', col: 0xc8ccd4 }],
    pect: { t: 0.24, len: 0.1, col: 0x2a3050 }, pelv: { t: 0.28, len: 0.06, col: 0x6a7080 },
    tail: { kind: 'lunate', len: 0.2, span: 0.2, col: 0x22284a }, eye: { t: 0.08, v: 0.3, r: 0.026, iris: 0xd8d8d0 },
    finlets: { n: 7, col: 0x3a4060 },
    paint: (t, v) => { let c = shade(0x262a58, 0xdce0e8, 0.25, 0.2)(v); if (v < 0.1 && v > -0.8 && t > 0.22 && t < 0.92) { const b = ((v + 0.8) / 0.9) * 4.5; if (b % 1 < 0.42) c = mix(c, 0x24263a, 0.85); } return c; },
  },
  // 紅甘：修長；藍灰背、銀白肚、中間琥珀色縱帶；嘴經眼睛到第一背鰭的斜暗帶；尾叉形
  kanpachi: {
    tailLen: 0.19, prof: [[0, 0.01, 0.007, -0.004], [0.1, 0.075, 0.05, 0], [0.35, 0.13, 0.07, 0], [0.7, 0.085, 0.045, 0], [1, 0.022, 0.018, 0]],
    dorsal: [{ t0: 0.3, t1: 0.38, h: 0.035, shape: 'spiny', col: 0x5a6068 }, { t0: 0.42, t1: 0.86, h: 0.07, shape: 'falcate', col: 0x6a6a5a }],
    anal: [{ t0: 0.6, t1: 0.86, h: 0.055, shape: 'falcate', col: 0xb8a060 }],
    pect: { t: 0.24, len: 0.12, col: 0x8a8a7a }, pelv: { t: 0.3, len: 0.09, col: 0xd8c070 },
    tail: { kind: 'fork', len: 0.19, span: 0.15, col: 0xa89050 }, eye: { t: 0.08, v: 0.35, r: 0.026, iris: 0xe0d8b8 },
    paint: (t, v) => {
      let c = shade(0x5a6270, 0xeef0f2, 0.1, 0.3)(v);
      if (Math.abs(v - 0.05) < 0.11 && t > 0.1) c = mix(c, 0xd8a040, 0.8);
      if (t < 0.32 && Math.abs(v - (0.1 + t * 2.6)) < 0.26 && v > 0.05) c = mix(c, 0x2a2a30, 0.8);
      return c;
    },
  },
  // 虎斑（老虎斑）：粗壯；淡黃褐、密褐點＋5 列深褐大斑；尾柄黑鞍斑；尾圓
  torahata: {
    tailLen: 0.16, prof: [[0, 0.03, 0.022, -0.02], [0.07, 0.1, 0.08, 0], [0.3, 0.17, 0.1, 0.0], [0.65, 0.13, 0.08, 0.0], [1, 0.065, 0.035, 0]],
    dorsal: [{ t0: 0.28, t1: 0.86, h: 0.085, shape: 'spiny', col: 0xa88a58, spots: 0x5a3e22 }], anal: [{ t0: 0.62, t1: 0.86, h: 0.08, shape: 'soft', col: 0xa88a58, spots: 0x5a3e22 }],
    pect: { t: 0.25, len: 0.15, col: 0xb89a62 }, pelv: { t: 0.29, len: 0.1, col: 0x8a6a42 },
    tail: { kind: 'round', len: 0.16, span: 0.11, col: 0xa88a58 }, eye: { t: 0.09, v: 0.45, r: 0.025, iris: 0xc8a050 },
    paint: (t, v) => {
      let c = shade(0xb4945c, 0xe0cfa4, -0.5, 0.4)(v);
      if (t > 0.88 && v > 0.4) return 0x1a1410;
      const blot = Math.sin(t * Math.PI * 2 * 5 + 0.8) * Math.sin((v + 1) * Math.PI * 1.6 + t * 4);
      if (t > 0.12 && t < 0.9 && blot > 0.45) c = mix(c, 0x5a3e22, 0.8);
      if (spot(t, v, 0.03, 0.11, 0.3, 11)) c = mix(c, 0x6a4a2a, 0.6);
      return c;
    },
  },
  // 鬼頭刀：額頭陡直；背鰭從頭到尾；藍綠背、金黃身體、藍點；尾深叉
  shiira: {
    tailLen: 0.18, prof: [[0, 0.06, 0.02, -0.02], [0.03, 0.12, 0.035, 0.0], [0.12, 0.14, 0.05, 0], [0.45, 0.11, 0.045, 0], [0.85, 0.045, 0.02, 0], [1, 0.022, 0.014, 0]],
    dorsal: [{ t0: 0.03, t1: 0.9, h: 0.06, shape: 'soft', col: 0x1a5a8a }], anal: [{ t0: 0.5, t1: 0.9, h: 0.05, shape: 'soft', col: 0xc8b040 }],
    pect: { t: 0.18, len: 0.11, col: 0xc8b040 }, pelv: { t: 0.2, len: 0.08, col: 0xd8c860 },
    tail: { kind: 'fork', len: 0.18, span: 0.15, col: 0xb8a040 }, eye: { t: 0.06, v: -0.05, r: 0.024, iris: 0xe8d8a0 },
    paint: (t, v) => {
      let c = mix(0xeee2a0, 0xd8b428, ss(-0.7, -0.2, v));
      c = mix(c, 0x1a7a8a, ss(0.35, 0.8, v));
      if (t > 0.08 && v > -0.6 && spot(t, v, 0.05, 0.2, 0.25, 13)) c = mix(c, 0x2a6ab0, 0.8);
      return c;
    },
  },
  // 浪人鰺：體高、頭陡；銀灰到深灰背；散黑點；側線後段粗稜鱗；鐮刀形第二背鰭臀鰭；尾深叉
  gt: {
    tailLen: 0.21, prof: [[0, 0.02, 0.01, -0.03], [0.04, 0.1, 0.04, 0.02], [0.25, 0.19, 0.07, 0.02], [0.55, 0.15, 0.06, 0], [0.88, 0.04, 0.025, 0], [1, 0.022, 0.02, 0]],
    dorsal: [{ t0: 0.28, t1: 0.36, h: 0.04, shape: 'spiny', col: 0x3a4048 }, { t0: 0.4, t1: 0.82, h: 0.12, shape: 'falcate', col: 0x3a4048 }],
    anal: [{ t0: 0.52, t1: 0.82, h: 0.1, shape: 'falcate', col: 0x5a6068 }],
    pect: { t: 0.24, len: 0.24, col: 0x7a8088 }, pelv: { t: 0.28, len: 0.08, col: 0x9aa0a6 },
    tail: { kind: 'fork', len: 0.21, span: 0.2, col: 0x3a4048 }, eye: { t: 0.07, v: 0.4, r: 0.028, iris: 0xd8d8c8 }, scutes: 0x5a6068,
    paint: (t, v) => { let c = shade(0x3e444c, 0xb6bcc2, 0.1, 0.45)(v); if (t > 0.15 && spot(t, v, 0.07, 0.3, 0.12, 17)) c = 0x14161a; return c; },
  },
  // 龍膽石斑：巨大；深灰褐＋淡黃斑塊；鰭黃色帶黑點；大嘴；尾圓
  tamakai: {
    tailLen: 0.15, prof: [[0, 0.04, 0.03, -0.025], [0.07, 0.11, 0.1, 0], [0.3, 0.16, 0.12, 0.0], [0.65, 0.13, 0.09, 0.0], [1, 0.07, 0.04, 0]],
    dorsal: [{ t0: 0.28, t1: 0.86, h: 0.07, shape: 'spiny', col: 0xd8b830, spots: 0x1a1810 }], anal: [{ t0: 0.62, t1: 0.86, h: 0.07, shape: 'soft', col: 0xd8b830, spots: 0x1a1810 }],
    pect: { t: 0.25, len: 0.14, col: 0xd8b830 }, pelv: { t: 0.29, len: 0.1, col: 0xc8a828 },
    tail: { kind: 'round', len: 0.15, span: 0.11, col: 0xd0b030 }, eye: { t: 0.09, v: 0.45, r: 0.022, iris: 0xc8a040 },
    paint: (t, v) => {
      let c = shade(0x403a30, 0x6a6250, -0.6, 0.4)(v);
      const b = Math.sin(t * 17 + Math.sin(v * 5) * 1.5) * Math.sin(v * 6 + t * 9);
      if (b > 0.4 && t > 0.06) c = mix(c, 0xc8b060, 0.75);
      return c;
    },
  },
  // 雨傘旗魚：長尖嘴、大帆背鰭（深藍黑點）；深藍背銀白肚；淺藍點組成的直紋；尾新月形
  kajiki: {
    tailLen: 0.17, prof: [[0, 0.012, 0.01, -0.01], [0.08, 0.06, 0.04, 0], [0.3, 0.085, 0.05, 0], [0.7, 0.055, 0.035, 0], [0.95, 0.016, 0.018, 0], [1, 0.012, 0.016, 0]],
    dorsal: [{ t0: 0.1, t1: 0.66, h: 0.26, shape: 'sail', col: 0x2a4c96, spots: 0x101c3a }, { t0: 0.86, t1: 0.9, h: 0.03, shape: 'falcate', col: 0x1a2a5a }],
    anal: [{ t0: 0.58, t1: 0.68, h: 0.05, shape: 'falcate', col: 0x8a9ab0 }],
    pect: { t: 0.18, len: 0.12, col: 0x2a3a6a }, pelv: { t: 0.2, len: 0.22, col: 0x1a2a5a },
    tail: { kind: 'lunate', len: 0.17, span: 0.2, col: 0x1a2a5a }, eye: { t: 0.06, v: 0.25, r: 0.018, iris: 0xd0d8e8 }, bill: 0.24,
    paint: (t, v) => {
      let c = shade(0x1c2a58, 0xe4e8f0, -0.1, 0.25)(v);
      const bar = (t * 18) % 1;
      if (t > 0.15 && t < 0.92 && v > -0.4 && bar > 0.35 && bar < 0.6 && ((Math.floor((v + 1) * 6) % 2) === 0)) c = 0x7ab8e8;
      return c;
    },
  },
  // 黑鮪魚：巨大魚雷形；黑藍背、銀灰肚帶淡斑；黃色離鰭鑲黑邊；短胸鰭；尾新月形
  maguro: {
    tailLen: 0.19, prof: [[0, 0.014, 0.012, -0.004], [0.1, 0.1, 0.085, 0], [0.38, 0.16, 0.13, 0], [0.72, 0.09, 0.075, 0], [0.95, 0.02, 0.028, 0], [1, 0.016, 0.024, 0]],
    dorsal: [{ t0: 0.3, t1: 0.46, h: 0.07, shape: 'spiny', col: 0x1a2038 }, { t0: 0.52, t1: 0.6, h: 0.07, shape: 'falcate', col: 0x8a8040 }],
    anal: [{ t0: 0.58, t1: 0.66, h: 0.06, shape: 'falcate', col: 0xa8a080 }],
    pect: { t: 0.24, len: 0.1, col: 0x1a2038 }, pelv: { t: 0.27, len: 0.06, col: 0x6a7080 },
    tail: { kind: 'lunate', len: 0.19, span: 0.22, col: 0x141a30 }, eye: { t: 0.08, v: 0.25, r: 0.022, iris: 0xc8ccd8 },
    finlets: { n: 8, col: 0xe0c040 },
    paint: (t, v) => { let c = shade(0x121a36, 0xc6cad4, 0.2, 0.25)(v); if (v < -0.05 && t > 0.3 && t < 0.85 && spot(t, v, 0.06, 0.2, 0.22, 19)) c = mix(c, 0xeef0f4, 0.6); return c; },
  },
  // 土魠魚（康氏馬加鰆）：細長流線、尖頭；銀藍身體上波浪狀暗色直紋；兩背鰭、離鰭；尾深叉
  sawara: {
    tailLen: 0.17, prof: [[0, 0.008, 0.006, -0.003], [0.1, 0.05, 0.035, 0], [0.35, 0.075, 0.045, 0], [0.7, 0.055, 0.035, 0], [0.95, 0.014, 0.014, 0], [1, 0.012, 0.014, 0]],
    dorsal: [{ t0: 0.25, t1: 0.42, h: 0.04, shape: 'spiny', col: 0x2a3a50 }, { t0: 0.5, t1: 0.6, h: 0.05, shape: 'falcate', col: 0x34465e }],
    anal: [{ t0: 0.56, t1: 0.64, h: 0.045, shape: 'falcate', col: 0xc8ccd4 }],
    pect: { t: 0.2, len: 0.08, col: 0x3a4a60 }, pelv: { t: 0.26, len: 0.04, col: 0xd0d4da },
    tail: { kind: 'fork', len: 0.17, span: 0.15, col: 0x3a4a60 }, eye: { t: 0.06, v: 0.3, r: 0.02, iris: 0xd8dce0 },
    finlets: { n: 9, col: 0x8a96a8 },
    paint: (t, v) => {
      let c = shade(0x2e4a6a, 0xe4e8ee, 0.05, 0.3)(v);
      if (v > -0.35 && t > 0.2 && t < 0.92 && Math.sin(t * 70 + Math.sin(v * 5) * 1.6) > 0.55) c = mix(c, 0x223448, 0.75);
      return c;
    },
  },
  // 海鱺（軍曹魚）：修長、頭寬扁；深褐色、兩條淡色縱帶；第一背鰭短硬棘；尾新月形
  sugi: {
    tailLen: 0.19, prof: [[0, 0.02, 0.03, -0.006], [0.08, 0.05, 0.075, 0], [0.3, 0.085, 0.085, 0], [0.65, 0.07, 0.06, 0], [0.95, 0.022, 0.02, 0], [1, 0.018, 0.016, 0]],
    dorsal: [{ t0: 0.22, t1: 0.36, h: 0.025, shape: 'spiny', col: 0x2a2018 }, { t0: 0.42, t1: 0.78, h: 0.07, shape: 'falcate', col: 0x2a2018 }],
    anal: [{ t0: 0.5, t1: 0.78, h: 0.055, shape: 'falcate', col: 0x3a3028 }],
    pect: { t: 0.2, len: 0.14, col: 0x2a2018, v: -0.3 }, pelv: { t: 0.3, len: 0.06, col: 0x4a3e30 },
    tail: { kind: 'lunate', len: 0.19, span: 0.17, col: 0x2a2018 }, eye: { t: 0.06, v: 0.25, r: 0.02, iris: 0xc8b890 },
    paint: (t, v) => {
      let c = shade(0x3a2a1c, 0xd8d0c0, -0.4, 0.4)(v);
      if (Math.abs(v - 0.3) < 0.08) c = mix(c, 0xe6dcc8, 0.8);
      if (Math.abs(v + 0.12) < 0.07 && t > 0.08) c = mix(c, 0xd8ccb4, 0.7);
      return c;
    },
  },
  // 大軟絲（萊氏擬烏賊）：半透明米色到琥珀色的長外套膜（頭朝 +x 的是外套膜尖端）；整片側鰭；大眼；8 腕＋2 觸腕往後拖
  aoriika: {
    tailLen: 0, prof: [[0, 0.012, 0.012, 0], [0.08, 0.06, 0.07, 0], [0.3, 0.095, 0.11, 0], [0.6, 0.095, 0.11, 0], [0.76, 0.08, 0.09, 0], [0.8, 0.055, 0.062, 0], [0.88, 0.068, 0.076, 0], [1, 0.045, 0.05, 0]],
    dorsal: [], anal: [],
    pect: { t: 0.9, len: 0, col: 0xe8d2a8 },
    tail: { kind: 'none', len: 0, span: 0, col: 0xe8d2a8 }, eye: { t: 0.88, v: 0.15, r: 0.03, iris: 0x7ab0a8 },
    sideFin: { t0: 0.02, t1: 0.77, w: 0.1, col: 0xecd8b4, edge: 0xf6ead4, ruffle: 9, oval: true },
    arms: { n: 8, len: 0.24, tent: 0.34, col: 0xe2c494, tip: 0xc89a68, th: 0.015 },
    paint: (t, v) => {
      let c = shade(0xd8b07a, 0xf4ead8, -0.2, 0.5)(v);
      if (v > -0.3 && spot(t, v, 0.04, 0.16, 0.3, 23)) c = mix(c, 0xa8744a, 0.55);
      if (t > 0.8) c = mix(c, 0xe0c090, 0.4);
      return c;
    },
  },
  // 花枝（虎斑烏賊）：寬橢圓外套膜；背上深褐白斑馬紋；邊緣皺皺的窄鰭；腕短、觸腕末端像小槳
  kouika: {
    tailLen: 0, prof: [[0, 0.04, 0.05, 0], [0.06, 0.1, 0.13, 0], [0.35, 0.125, 0.18, 0], [0.65, 0.115, 0.165, 0], [0.78, 0.08, 0.11, 0], [0.82, 0.065, 0.085, 0], [0.9, 0.072, 0.09, 0], [1, 0.045, 0.058, 0]],
    dorsal: [], anal: [],
    pect: { t: 0.9, len: 0, col: 0xd8c8b0 },
    tail: { kind: 'none', len: 0, span: 0, col: 0xd8c8b0 }, eye: { t: 0.89, v: 0.25, r: 0.026, iris: 0xd0b060 },
    sideFin: { t0: 0.03, t1: 0.78, w: 0.032, col: 0xd8c8b0, edge: 0xf4ece0, ruffle: 12 },
    arms: { n: 8, len: 0.15, tent: 0.22, col: 0xc8b090, tip: 0x8a6a4a, th: 0.018 },
    paint: (t, v) => {
      let c = shade(0x8a6a4a, 0xf0e8dc, -0.3, 0.4)(v);
      if (v > -0.15 && t < 0.8 && Math.sin(t * 44 + Math.sin(v * 4 + t * 9) * 1.4) > 0.15) c = mix(c, 0x3a2818, 0.82);
      else if (v > -0.15 && t < 0.8) c = mix(c, 0xf2ece2, 0.55);
      return c;
    },
  },
  // 黑皮旗魚（黑槍魚／藍槍魚）：比雨傘旗魚壯；長而粗的尖嘴；短尖背鰭（不是大帆）；鈷藍背、淡藍直紋；巨大新月形尾
  kurokajiki: {
    tailLen: 0.19, prof: [[0, 0.014, 0.012, -0.01], [0.08, 0.075, 0.055, 0], [0.3, 0.11, 0.07, 0], [0.65, 0.075, 0.05, 0], [0.95, 0.02, 0.022, 0], [1, 0.015, 0.018, 0]],
    dorsal: [{ t0: 0.1, t1: 0.2, h: 0.09, shape: 'falcate', col: 0x1a2c5a }, { t0: 0.2, t1: 0.62, h: 0.022, shape: 'low', col: 0x1a2c5a }, { t0: 0.86, t1: 0.9, h: 0.03, shape: 'falcate', col: 0x14244a }],
    anal: [{ t0: 0.58, t1: 0.68, h: 0.06, shape: 'falcate', col: 0x8a9ab0 }],
    pect: { t: 0.17, len: 0.2, col: 0x1a2c5a, v: -0.4 }, pelv: { t: 0.2, len: 0.08, col: 0x1a2a5a },
    tail: { kind: 'lunate', len: 0.19, span: 0.26, col: 0x14244a }, eye: { t: 0.06, v: 0.25, r: 0.02, iris: 0xd0d8e8 }, bill: 0.22, billW: 0.013,
    paint: (t, v) => {
      let c = shade(0x14306e, 0xe8ecf2, -0.05, 0.25)(v);
      const bar = (t * 14) % 1;
      if (t > 0.15 && t < 0.9 && v > -0.3 && bar > 0.4 && bar < 0.55) c = mix(c, 0x9ac8ee, 0.55);
      return c;
    },
  },
  // 大目鮪：體高、眼睛大、胸鰭長；深藍背銀白肚；黃色離鰭；尾新月形
  mebachi: {
    tailLen: 0.19, prof: [[0, 0.016, 0.014, -0.004], [0.1, 0.12, 0.095, 0], [0.36, 0.18, 0.13, 0], [0.7, 0.1, 0.08, 0], [0.95, 0.02, 0.028, 0], [1, 0.016, 0.024, 0]],
    dorsal: [{ t0: 0.28, t1: 0.44, h: 0.08, shape: 'spiny', col: 0x14204a }, { t0: 0.5, t1: 0.58, h: 0.09, shape: 'falcate', col: 0xb8a040 }],
    anal: [{ t0: 0.56, t1: 0.64, h: 0.085, shape: 'falcate', col: 0xc8b860 }],
    pect: { t: 0.24, len: 0.24, col: 0x14204a, v: -0.1 }, pelv: { t: 0.27, len: 0.06, col: 0x6a7080 },
    tail: { kind: 'lunate', len: 0.2, span: 0.24, col: 0x101a3a }, eye: { t: 0.085, v: 0.3, r: 0.038, iris: 0xc8ccd8 },
    finlets: { n: 8, col: 0xe8c838 },
    paint: (t, v) => { let c = shade(0x0e1c44, 0xd0d4dc, 0.15, 0.25)(v); if (Math.abs(v - 0.15) < 0.1 && t > 0.1 && t < 0.85) c = mix(c, 0x3a5ab0, 0.4); return c; },
  },
  // 雙髻鯊（丫髻鮫）：T 字形槌頭、眼睛在兩端；高鐮刀形第一背鰭；歪尾（上葉長）；石板灰背、白肚
  shumoku: {
    tailLen: 0.24, prof: [[0, 0.012, 0.03, 0], [0.06, 0.04, 0.045, 0], [0.3, 0.085, 0.07, 0], [0.55, 0.07, 0.055, 0], [0.85, 0.03, 0.025, 0], [1, 0.018, 0.016, 0.006]],
    dorsal: [{ t0: 0.28, t1: 0.38, h: 0.17, shape: 'falcate', col: 0x56626c }, { t0: 0.74, t1: 0.78, h: 0.03, shape: 'falcate', col: 0x56626c }],
    anal: [{ t0: 0.72, t1: 0.76, h: 0.03, shape: 'falcate', col: 0x8a949c }],
    pect: { t: 0.22, len: 0.17, col: 0x5a6670, v: -0.6 }, pelv: { t: 0.55, len: 0.05, col: 0x8a949c },
    tail: { kind: 'shark', len: 0.24, span: 0.2, col: 0x56626c }, eye: { t: 0.02, v: 0, r: 0, iris: 0xd8d0a0 },
    hammer: { span: 0.15, len: 0.07, col: 0x6a747e, under: 0xdfe4e8 },
    paint: (t, v) => shade(0x5e6a74, 0xe8ecef, -0.2, 0.25)(v),
  },
  // 翻車魚（曼波魚）：巨大扁圓盤；背鰭臀鰭又高又尖；沒有正常尾巴，只有波浪狀舵鰭；銀灰斑駁
  manbou: {
    tailLen: 0.1, prof: [[0, 0.07, 0.03, -0.01], [0.06, 0.2, 0.05, 0], [0.3, 0.3, 0.07, 0], [0.6, 0.28, 0.065, 0], [0.85, 0.22, 0.05, 0], [1, 0.19, 0.04, 0]],
    dorsal: [{ t0: 0.66, t1: 0.82, h: 0.32, shape: 'falcate', col: 0x7a838c }], anal: [{ t0: 0.66, t1: 0.82, h: 0.32, shape: 'falcate', col: 0x8a929a }],
    pect: { t: 0.3, len: 0.07, col: 0x8a929a, v: 0.1 },
    tail: { kind: 'clavus', len: 0.1, span: 0.2, col: 0x9aa2a8, edge: 0x6e767e }, eye: { t: 0.08, v: 0.25, r: 0.022, iris: 0xc8ccd0 },
    paint: (t, v) => {
      let c = shade(0x7c858e, 0xd8dde0, -0.2, 0.5)(v);
      if (spot(t, v, 0.07, 0.22, 0.4, 29)) c = mix(c, 0xe6eaec, 0.5);
      if (spot(t, v, 0.05, 0.16, 0.22, 31)) c = mix(c, 0x5e666e, 0.45);
      return c;
    },
  },
  // ---------- 2026-11 新魚種 ----------
  // 嘉鱲（真鯛）：體高側扁、背高拱；粉紅玫瑰紅、藍色亮點；尾叉形、後緣暗
  madai: {
    tailLen: 0.2, prof: [[0, 0.008, 0.005, -0.01], [0.08, 0.09, 0.03, 0.01], [0.3, 0.21, 0.06, 0.03], [0.55, 0.17, 0.05, 0.01], [0.85, 0.07, 0.025, 0], [1, 0.045, 0.015, 0]],
    dorsal: [{ t0: 0.22, t1: 0.82, h: 0.09, shape: 'spiny', col: 0xd8707a }], anal: [{ t0: 0.6, t1: 0.82, h: 0.07, shape: 'soft', col: 0xe89aa0 }],
    pect: { t: 0.27, len: 0.2, col: 0xf0a0a8 }, pelv: { t: 0.32, len: 0.1, col: 0xf0b8bc },
    tail: { kind: 'fork', len: 0.2, span: 0.16, col: 0xd8606c, edge: 0x6a2a30 }, eye: { t: 0.08, v: 0.35, r: 0.03, iris: 0xe8c890 },
    paint: (t, v) => { let c = shade(0xe0606c, 0xf8e4e4, -0.2, 0.45)(v); if (v > -0.2 && t > 0.12 && t < 0.88 && spot(t, v, 0.04, 0.14, 0.15, 41)) c = 0x5aa8e8; return c; },
  },
  // 烏魚（鯔）：魚雷形、頭寬扁；暗灰背銀灰身、淡暗縱紋；兩個小背鰭分很開；尾叉形
  bora: {
    tailLen: 0.18, prof: [[0, 0.02, 0.03, -0.004], [0.08, 0.055, 0.075, 0], [0.3, 0.095, 0.085, 0], [0.65, 0.075, 0.06, 0], [0.95, 0.025, 0.02, 0], [1, 0.02, 0.016, 0]],
    dorsal: [{ t0: 0.36, t1: 0.44, h: 0.06, shape: 'spiny', col: 0x3a4450 }, { t0: 0.6, t1: 0.68, h: 0.05, shape: 'soft', col: 0x3a4450 }],
    anal: [{ t0: 0.6, t1: 0.7, h: 0.04, shape: 'soft', col: 0xb8c0c8 }],
    pect: { t: 0.22, len: 0.1, col: 0x5a6470, v: 0.2 }, pelv: { t: 0.36, len: 0.06, col: 0xc8d0d6 },
    tail: { kind: 'fork', len: 0.18, span: 0.13, col: 0x4a5460 }, eye: { t: 0.05, v: 0.2, r: 0.022, iris: 0xd8d0b0 },
    paint: (t, v) => { let c = shade(0x3a4652, 0xe4e8ec, 0.0, 0.4)(v); const st = Math.abs((((v * 7) % 1) + 1) % 1 - 0.5); if (v > -0.3 && v < 0.7 && st < 0.08 && t > 0.1) c = mix(c, 0x5a6672, 0.5); return c; },
  },
  // 河豚（鼓起來）：圓球、滿身小刺；橄欖褐背深色斑、雪白肚；小胸鰭、小圓尾
  fugu: {
    tailLen: 0.12, prof: [[0, 0.06, 0.06, 0], [0.08, 0.2, 0.2, 0], [0.4, 0.3, 0.3, 0], [0.75, 0.2, 0.2, 0], [0.95, 0.06, 0.06, 0], [1, 0.04, 0.04, 0]],
    dorsal: [{ t0: 0.72, t1: 0.82, h: 0.05, shape: 'soft', col: 0x8a7a48 }], anal: [{ t0: 0.72, t1: 0.82, h: 0.04, shape: 'soft', col: 0xe8e0c8 }],
    pect: { t: 0.2, len: 0.07, col: 0xc8b070, v: 0 },
    tail: { kind: 'round', len: 0.12, span: 0.08, col: 0xa89060 }, eye: { t: 0.12, v: 0.4, r: 0.04, iris: 0x40c0a0 },
    spikes: { n: 56, len: 0.045, col: 0xe8e0c8, t0: 0.12, t1: 0.85 },
    paint: (t, v) => { if (v < -0.15) return 0xf6f4ee; let c = shade(0x6a6a30, 0xc8c08a, 0.25, 0.4)(v); if (spot(t, v, 0.08, 0.2, 0.28, 61)) c = 0x2e2c1a; return c; },
  },
  // 紅鰷（紅石斑類）：粗壯大嘴；朱紅到珊瑚紅、淡暗橫帶；鰭緣鑲黃；圓尾
  akahata: {
    tailLen: 0.17, prof: [[0, 0.012, 0.01, -0.012], [0.1, 0.1, 0.065, 0], [0.35, 0.14, 0.078, 0.005], [0.7, 0.1, 0.055, 0], [1, 0.05, 0.025, 0]],
    dorsal: [{ t0: 0.22, t1: 0.5, h: 0.07, shape: 'spiny', col: 0xc83020, spots: 0xf0c030 }, { t0: 0.5, t1: 0.8, h: 0.08, shape: 'soft', col: 0xd84030, spots: 0xf0c030 }],
    anal: [{ t0: 0.62, t1: 0.8, h: 0.07, shape: 'soft', col: 0xd84030 }],
    pect: { t: 0.25, len: 0.14, col: 0xe8783a }, pelv: { t: 0.3, len: 0.08, col: 0xe05a3a },
    tail: { kind: 'round', len: 0.17, span: 0.12, col: 0xc83a28, edge: 0xf0c030 }, eye: { t: 0.08, v: 0.35, r: 0.026, iris: 0xe8d080 },
    paint: (t, v) => { let c = shade(0xc8281c, 0xf0806a, -0.3, 0.4)(v); if (t > 0.15 && t < 0.92 && v > -0.4 && Math.sin((t - 0.15) * Math.PI * 2 / 0.13) > 0.7) c = mix(c, 0x7a1a14, 0.35); return c; },
  },
  // 比目魚（牙鮃）：平躺的扁橢圓（背朝上）；兩眼在上面；沙褐斑點、底下雪白；邊緣一圈鰭；水平圓尾
  hirame: {
    tailLen: 0.14, prof: [[0, 0.012, 0.03, 0], [0.08, 0.028, 0.12, 0], [0.35, 0.035, 0.2, 0], [0.7, 0.028, 0.15, 0], [0.92, 0.015, 0.05, 0], [1, 0.012, 0.035, 0]],
    dorsal: [], anal: [],
    pect: { t: 0.25, len: 0, col: 0xa08a64 },
    tail: { kind: 'round', len: 0.14, span: 0.08, col: 0x9a845e, flat: true }, eye: { t: 0.1, v: 0.92, r: 0.022, iris: 0xd8c890 },
    sideFin: { t0: 0.06, t1: 0.92, w: 0.05, col: 0xa08a64, edge: 0x8a7450, ruffle: 10, oval: true },
    paint: (t, v) => { if (v < 0) return 0xf4f2ec; let c = 0xa88c62; if (spot(t, v, 0.06, 0.2, 0.3, 71)) c = 0x6a5438; else if (spot(t, v, 0.05, 0.16, 0.22, 73)) c = 0xd8c8a0; return c; },
  },
  // 金梭魚（魣）：又細又長、尖頭；銀身、背上暗色 V 字橫紋；兩個背鰭分很開；尾深叉
  kamasu: {
    tailLen: 0.15, prof: [[0, 0.006, 0.005, -0.006], [0.06, 0.035, 0.03, 0], [0.3, 0.06, 0.045, 0], [0.7, 0.05, 0.035, 0], [0.95, 0.016, 0.014, 0], [1, 0.013, 0.012, 0]],
    dorsal: [{ t0: 0.36, t1: 0.44, h: 0.04, shape: 'spiny', col: 0x3a4a5a }, { t0: 0.66, t1: 0.74, h: 0.035, shape: 'soft', col: 0x3a4a5a }],
    anal: [{ t0: 0.66, t1: 0.74, h: 0.03, shape: 'soft', col: 0xc8d0d8 }],
    pect: { t: 0.2, len: 0.07, col: 0x8a96a2 }, pelv: { t: 0.4, len: 0.05, col: 0xd0d6dc },
    tail: { kind: 'fork', len: 0.15, span: 0.11, col: 0x4a5868 }, eye: { t: 0.07, v: 0.3, r: 0.016, iris: 0xd8dce0 },
    paint: (t, v) => { let c = shade(0x4a5a6a, 0xeef2f4, 0.05, 0.3)(v); if (v > 0.15 && t > 0.12 && t < 0.9 && (((t * 16 + Math.abs(v - 0.55) * 0.9) % 1) + 1) % 1 < 0.3) c = mix(c, 0x2a323a, 0.6); return c; },
  },
  // 章魚：圓鼓的紅褐色頭（外套膜）；8 隻長腕往四周彎曲散開；沒有觸腕
  tako: {
    tailLen: 0, prof: [[0, 0.06, 0.06, 0], [0.1, 0.16, 0.15, 0], [0.35, 0.2, 0.18, 0], [0.6, 0.15, 0.13, 0], [0.75, 0.09, 0.085, 0], [0.85, 0.1, 0.1, 0], [1, 0.08, 0.08, 0]],
    dorsal: [], anal: [],
    pect: { t: 0.9, len: 0, col: 0xb0543a },
    tail: { kind: 'none', len: 0, span: 0, col: 0xb0543a }, eye: { t: 0.8, v: 0.45, r: 0.03, iris: 0xe0c060 },
    arms: { n: 8, len: 0.75, tent: 0, col: 0xb0543a, tip: 0xe0a080, th: 0.035, spread: 0.22, seg: 8 },
    paint: (t, v) => { let c = shade(0x9a3a26, 0xd88a6a, -0.3, 0.5)(v); if (v > -0.3 && spot(t, v, 0.05, 0.16, 0.25, 81)) c = mix(c, 0xe8a888, 0.5); return c; },
  },
  // 魟魚：菱形扁平盤、背面石板褐帶斑點、腹面淡白；鞭狀長尾、尾上硬棘
  ei: {
    tailLen: 0, prof: [[0, 0.01, 0.04, 0], [0.08, 0.03, 0.2, 0], [0.25, 0.045, 0.36, 0], [0.42, 0.04, 0.22, 0], [0.5, 0.022, 0.06, 0], [0.55, 0.012, 0.014, 0], [1, 0.003, 0.003, 0]],
    dorsal: [{ t0: 0.58, t1: 0.62, h: 0.025, shape: 'falcate', col: 0x3a3028 }], anal: [],
    pect: { t: 0.2, len: 0, col: 0x6a5a4a },
    tail: { kind: 'none', len: 0, span: 0, col: 0x4a4038 }, eye: { t: 0.1, v: 0.85, r: 0.015, iris: 0x8a7a50 },
    paint: (t, v) => { if (t > 0.52) return 0x4a4038; if (v < 0) return 0xf0ece4; let c = 0x6a5a4a; if (spot(t, v, 0.06, 0.25, 0.25, 91)) c = 0x3e3228; return c; },
  },
  // 皇帶魚（地震魚）：超長銀色緞帶；頭上鮮紅冠鬣、紅色背鰭一路到尾；紅色細長腹鰭
  ryugu: {
    tailLen: 0, prof: [[0, 0.02, 0.01, 0], [0.05, 0.042, 0.012, 0], [0.2, 0.046, 0.012, 0], [0.7, 0.034, 0.01, 0], [1, 0.006, 0.004, 0]],
    dorsal: [{ t0: 0, t1: 0.06, h: 0.12, shape: 'falcate', col: 0xe0202a }, { t0: 0.07, t1: 1, h: 0.035, shape: 'ribbon', col: 0xe83a3a }], anal: [],
    pect: { t: 0.06, len: 0.03, col: 0xe0303a }, pelv: { t: 0.08, len: 0.12, col: 0xe0303a },
    tail: { kind: 'none', len: 0, span: 0, col: 0xc0ccd8 }, eye: { t: 0.03, v: 0.2, r: 0.014, iris: 0xd8d8d8 },
    paint: (t, v) => { let c = shade(0xb8c4d0, 0xf2f6f8, 0.2, 0.5)(v); if (t > 0.08 && spot(t, v, 0.03, 0.3, 0.2, 101)) c = 0x5a6a7a; return c; },
  },
  // 鬼蝠魟：巨大菱形雙翼；深藍黑背、白色肩斑、白腹；兩片往前伸的頭鰭；細鞭尾
  manta: {
    tailLen: 0, prof: [[0, 0.03, 0.08, 0], [0.06, 0.05, 0.2, 0], [0.28, 0.06, 0.62, 0], [0.45, 0.05, 0.25, 0], [0.58, 0.025, 0.06, 0], [0.64, 0.012, 0.012, 0], [1, 0.003, 0.003, 0]],
    dorsal: [{ t0: 0.5, t1: 0.55, h: 0.03, shape: 'falcate', col: 0x161c28 }], anal: [],
    pect: { t: 0.2, len: 0, col: 0x1a2232 },
    tail: { kind: 'none', len: 0, span: 0, col: 0x161c28 }, eye: { t: 0.03, v: 0.2, r: 0.014, iris: 0x8a90a0 },
    horns: { len: 0.09, col: 0x1a2232 },
    paint: (t, v) => {
      if (t > 0.6) return 0x161c28;
      if (v < 0) return Math.abs(v) < 0.12 ? 0x2a3242 : 0xf2f4f6;
      // 白色肩斑：頭兩側、靠近身體中線
      if (t > 0.08 && t < 0.3 && v > 0.8 && v < 0.95) return 0xe8ecef;
      return 0x1a2232;
    },
  },
  // 鯨鯊：頭寬扁、大嘴在最前面；深石板藍背、淡白斑點和格紋；高背鰭；大新月尾
  jinbei: {
    tailLen: 0.24, prof: [[0, 0.05, 0.09, -0.01], [0.06, 0.08, 0.12, 0], [0.3, 0.12, 0.12, 0.01], [0.6, 0.09, 0.08, 0], [0.85, 0.04, 0.035, 0], [1, 0.025, 0.02, 0.006]],
    dorsal: [{ t0: 0.38, t1: 0.5, h: 0.13, shape: 'falcate', col: 0x2a3a52 }, { t0: 0.72, t1: 0.76, h: 0.04, shape: 'falcate', col: 0x2a3a52 }],
    anal: [{ t0: 0.72, t1: 0.76, h: 0.03, shape: 'falcate', col: 0x5a6a80 }],
    pect: { t: 0.2, len: 0.2, col: 0x34465e, v: -0.6 }, pelv: { t: 0.55, len: 0.05, col: 0x5a6a80 },
    tail: { kind: 'shark', len: 0.24, span: 0.24, col: 0x2a3a52 }, eye: { t: 0.05, v: 0.1, r: 0.012, iris: 0x8a9098 },
    paint: (t, v) => {
      if (t < 0.025 && Math.abs(v) < 0.25) return 0x1a1e24;
      if (v < -0.25) return 0xe8ecef;
      let c = shade(0x34465e, 0x8a9aae, -0.15, 0.2)(v);
      if (spot(t, v, 0.035, 0.14, 0.25, 111)) c = 0xe8eef2;
      else if (t > 0.1 && ((t * 24) % 1) < 0.08) c = mix(c, 0xc8d4de, 0.7);
      return c;
    },
  },
  // 大王烏賊：巨大紅到橘紅色的魚雷形外套膜；尾端大側鰭；又大又黑的眼睛；8 隻粗腕＋2 隻特長觸腕
  daiouika: {
    tailLen: 0, prof: [[0, 0.01, 0.01, 0], [0.06, 0.045, 0.05, 0], [0.3, 0.07, 0.08, 0], [0.62, 0.075, 0.085, 0], [0.7, 0.06, 0.07, 0], [0.74, 0.05, 0.055, 0], [0.84, 0.07, 0.075, 0], [1, 0.05, 0.05, 0]],
    dorsal: [], anal: [],
    pect: { t: 0.9, len: 0, col: 0xc84a30 },
    tail: { kind: 'none', len: 0, span: 0, col: 0xc84a30 }, eye: { t: 0.84, v: 0.2, r: 0.04, iris: 0x3a4048 },
    sideFin: { t0: 0, t1: 0.3, w: 0.14, col: 0xc83a24, edge: 0xe0563a, oval: true },
    arms: { n: 8, len: 0.4, tent: 0.95, col: 0xc84a30, tip: 0xe07a50, th: 0.022, seg: 6 },
    paint: (t, v) => { let c = shade(0xb0301c, 0xf0a080, -0.2, 0.5)(v); if (v > -0.2 && spot(t, v, 0.04, 0.16, 0.25, 121)) c = mix(c, 0x8a2010, 0.6); return c; },
  },
  // ---------- 2026-11-30 新魚種 15 種 ----------
  // 午仔魚（四指馬鮁）：銀白修長、吻鈍半透明；胸鰭下四根游離長鬚（用細長腹鰭代表）；尾大深叉
  tsubame: {
    tailLen: 0.22, prof: [[0, 0.02, 0.014, 0.004], [0.08, 0.07, 0.045, 0], [0.32, 0.11, 0.06, 0], [0.68, 0.075, 0.04, 0], [1, 0.025, 0.016, 0]],
    dorsal: [{ t0: 0.3, t1: 0.4, h: 0.07, shape: 'spiny', col: 0x8a96a0 }, { t0: 0.55, t1: 0.68, h: 0.06, shape: 'falcate', col: 0x8a96a0 }],
    anal: [{ t0: 0.56, t1: 0.7, h: 0.05, shape: 'falcate', col: 0xd8dde2 }],
    pect: { t: 0.2, len: 0.12, col: 0x5a646e }, pelv: { t: 0.22, len: 0.18, col: 0xeef0e8 },
    tail: { kind: 'fork', len: 0.22, span: 0.2, col: 0x8a96a0, edge: 0x4a525a }, eye: { t: 0.07, v: 0.4, r: 0.026, iris: 0xe8ece8 },
    paint: (t, v) => { if (t < 0.06 && v > -0.2) return 0xd8e0e4; return shade(0x7c8a96, 0xf2f4f4, 0.1, 0.4)(v); },
  },
  // 金錢魚（黑星銀䲁）：圓盤側扁；綠褐到銀、滿身黑圓點；背鰭前半硬棘
  kurohoshi: {
    tailLen: 0.16, prof: [[0, 0.012, 0.006, -0.01], [0.08, 0.12, 0.03, 0.01], [0.32, 0.24, 0.05, 0.02], [0.62, 0.2, 0.045, 0.0], [0.9, 0.06, 0.02, 0], [1, 0.045, 0.014, 0]],
    dorsal: [{ t0: 0.16, t1: 0.5, h: 0.09, shape: 'spiny', col: 0x5a6a4a }, { t0: 0.5, t1: 0.86, h: 0.08, shape: 'soft', col: 0x6a7a5a }],
    anal: [{ t0: 0.5, t1: 0.86, h: 0.08, shape: 'soft', col: 0x7a8a6a }],
    pect: { t: 0.27, len: 0.1, col: 0xa8b098 }, pelv: { t: 0.3, len: 0.08, col: 0x6a7a5a },
    tail: { kind: 'trunc', len: 0.16, span: 0.13, col: 0x6a7a5a }, eye: { t: 0.08, v: 0.35, r: 0.03, iris: 0xd8c890 },
    paint: (t, v) => { let c = shade(0x6a7a52, 0xd8dccc, -0.2, 0.5)(v); if (t > 0.1 && t < 0.92 && spot(t, v, 0.07, 0.24, 0.3, 131)) c = 0x1a1c18; return c; },
  },
  // 紅槽（紫紅笛鯛）：粗壯笛鯛；古銅紅褐；鰭帶橘紅；尾微凹
  gomafuedai: {
    tailLen: 0.18, prof: [[0, 0.01, 0.007, -0.01], [0.08, 0.09, 0.04, 0], [0.32, 0.16, 0.06, 0.01], [0.66, 0.11, 0.045, 0], [1, 0.04, 0.018, 0]],
    dorsal: [{ t0: 0.24, t1: 0.52, h: 0.08, shape: 'spiny', col: 0x8a3a2a }, { t0: 0.52, t1: 0.8, h: 0.07, shape: 'soft', col: 0xa04a32 }],
    anal: [{ t0: 0.62, t1: 0.8, h: 0.06, shape: 'soft', col: 0xc85a3a }],
    pect: { t: 0.25, len: 0.14, col: 0xd07848 }, pelv: { t: 0.3, len: 0.09, col: 0xd06a40 },
    tail: { kind: 'trunc', len: 0.18, span: 0.14, col: 0x9a4430, edge: 0x5a2418 }, eye: { t: 0.085, v: 0.4, r: 0.026, iris: 0xd8a050 },
    paint: (t, v) => { let c = shade(0x7a3020, 0xd89070, -0.3, 0.45)(v); if (v > -0.3 && t > 0.1 && spot(t, v, 0.035, 0.12, 0.2, 141)) c = mix(c, 0x4a1a10, 0.4); return c; },
  },
  // 海鰻（灰海鰻）：粗長圓筒；灰褐背銀白肚；背鰭臀鰭連到尾端；大嘴
  hamo: {
    tailLen: 0, prof: [[0, 0.014, 0.012, -0.004], [0.05, 0.035, 0.032, 0], [0.2, 0.045, 0.04, 0], [0.6, 0.038, 0.032, 0], [0.9, 0.018, 0.012, 0], [1, 0.004, 0.003, 0]],
    dorsal: [{ t0: 0.12, t1: 1, h: 0.02, shape: 'ribbon', col: 0x5a5448 }], anal: [{ t0: 0.4, t1: 1, h: 0.018, shape: 'ribbon', col: 0xb8b4a8 }],
    pect: { t: 0.1, len: 0.04, col: 0x8a8478 }, tail: { kind: 'none', len: 0, span: 0, col: 0 },
    eye: { t: 0.035, v: 0.45, r: 0.012, iris: 0xd8d0a0 },
    paint: (t, v) => { if (t < 0.045 && v < 0 && v > -0.5) return 0x2a2620; return shade(0x5e5848, 0xe8e6de, -0.1, 0.35)(v); },
  },
  // 紅喉（赤鯥）：小身體、超大眼；玫瑰紅背、銀粉肚
  nodoguro: {
    tailLen: 0.18, prof: [[0, 0.012, 0.008, -0.004], [0.08, 0.08, 0.045, 0], [0.32, 0.12, 0.06, 0], [0.68, 0.08, 0.04, 0], [1, 0.03, 0.016, 0]],
    dorsal: [{ t0: 0.28, t1: 0.46, h: 0.07, shape: 'spiny', col: 0xd8505a }, { t0: 0.5, t1: 0.74, h: 0.05, shape: 'soft', col: 0xe06a70 }],
    anal: [{ t0: 0.58, t1: 0.74, h: 0.05, shape: 'soft', col: 0xf0a0a0 }],
    pect: { t: 0.24, len: 0.13, col: 0xf08a8a }, pelv: { t: 0.28, len: 0.08, col: 0xf4b0b0 },
    tail: { kind: 'fork', len: 0.18, span: 0.13, col: 0xd8505a }, eye: { t: 0.09, v: 0.3, r: 0.045, iris: 0xe8e0d0 },
    paint: (t, v) => shade(0xd83a46, 0xf6dcdc, -0.15, 0.4)(v),
  },
  // 金目鱸（尖吻鱸）：修長鱸形、頭微凹；銀灰；紅金色眼；圓尾
  barramundi: {
    tailLen: 0.17, prof: [[0, 0.012, 0.008, 0.01], [0.1, 0.08, 0.05, 0.004], [0.36, 0.13, 0.065, 0.01], [0.7, 0.09, 0.045, 0], [1, 0.045, 0.022, 0]],
    dorsal: [{ t0: 0.3, t1: 0.5, h: 0.09, shape: 'spiny', col: 0x5a6068 }, { t0: 0.52, t1: 0.72, h: 0.07, shape: 'soft', col: 0x6a7078 }],
    anal: [{ t0: 0.6, t1: 0.74, h: 0.06, shape: 'soft', col: 0xb8bcc0 }],
    pect: { t: 0.24, len: 0.12, col: 0xa8acb0 }, pelv: { t: 0.3, len: 0.08, col: 0xd8dade },
    tail: { kind: 'round', len: 0.17, span: 0.13, col: 0x5a6068 }, eye: { t: 0.08, v: 0.45, r: 0.026, iris: 0xe08a30 },
    paint: (t, v) => shade(0x4e565e, 0xe6e8ea, 0.0, 0.35)(v),
  },
  // 烏金（帶卵烏魚）：烏魚體形但腹部更飽滿；腹部透金黃
  karasumi: {
    tailLen: 0.18, prof: [[0, 0.022, 0.032, -0.006], [0.08, 0.06, 0.08, -0.004], [0.32, 0.115, 0.1, -0.012], [0.62, 0.095, 0.075, -0.008], [0.95, 0.025, 0.02, 0], [1, 0.02, 0.016, 0]],
    dorsal: [{ t0: 0.36, t1: 0.44, h: 0.06, shape: 'spiny', col: 0x3a4450 }, { t0: 0.6, t1: 0.68, h: 0.05, shape: 'soft', col: 0x3a4450 }],
    anal: [{ t0: 0.6, t1: 0.7, h: 0.04, shape: 'soft', col: 0xd8c890 }],
    pect: { t: 0.22, len: 0.1, col: 0x5a6470, v: 0.2 }, pelv: { t: 0.36, len: 0.06, col: 0xe0d0a0 },
    tail: { kind: 'fork', len: 0.18, span: 0.13, col: 0x4a5460 }, eye: { t: 0.05, v: 0.2, r: 0.022, iris: 0xe0c870 },
    paint: (t, v) => { let c = shade(0x3a4652, 0xe8eaec, 0.0, 0.4)(v); if (v < -0.2 && t > 0.2 && t < 0.75) c = mix(c, 0xe8b84a, 0.55); return c; },
  },
  // 黃鰭鮪：鮪魚體形；金黃縱帶；第二背鰭、臀鰭又長又黃；黃色離鰭
  kihada: {
    tailLen: 0.19, prof: [[0, 0.012, 0.01, -0.004], [0.1, 0.09, 0.075, 0], [0.36, 0.145, 0.115, 0], [0.72, 0.08, 0.065, 0], [0.95, 0.018, 0.026, 0], [1, 0.015, 0.022, 0]],
    dorsal: [{ t0: 0.28, t1: 0.44, h: 0.07, shape: 'spiny', col: 0x14204a }, { t0: 0.5, t1: 0.58, h: 0.2, shape: 'falcate', col: 0xf0c020 }],
    anal: [{ t0: 0.56, t1: 0.64, h: 0.19, shape: 'falcate', col: 0xf0c830 }],
    pect: { t: 0.24, len: 0.17, col: 0x14204a, v: -0.1 }, pelv: { t: 0.27, len: 0.06, col: 0x6a7080 },
    tail: { kind: 'lunate', len: 0.19, span: 0.24, col: 0x18244a }, eye: { t: 0.08, v: 0.28, r: 0.024, iris: 0xc8ccd8 },
    finlets: { n: 8, col: 0xf0c830 },
    paint: (t, v) => { let c = shade(0x101e46, 0xdcdfe6, 0.15, 0.22)(v); if (Math.abs(v - 0.08) < 0.08 && t > 0.08 && t < 0.88) c = mix(c, 0xf0c030, 0.7); return c; },
  },
  // 煙仔虎（棘鰆）：細長魚雷、尖嘴；鋼藍背、鈷藍直紋；背鰭長低；離鰭
  wahoo: {
    tailLen: 0.15, prof: [[0, 0.006, 0.006, -0.002], [0.08, 0.04, 0.032, 0], [0.32, 0.065, 0.045, 0], [0.75, 0.05, 0.035, 0], [0.96, 0.012, 0.014, 0], [1, 0.01, 0.012, 0]],
    dorsal: [{ t0: 0.2, t1: 0.56, h: 0.035, shape: 'low', col: 0x1e3460 }, { t0: 0.6, t1: 0.66, h: 0.03, shape: 'falcate', col: 0x1e3460 }],
    anal: [{ t0: 0.6, t1: 0.66, h: 0.03, shape: 'falcate', col: 0xb8c4d0 }],
    pect: { t: 0.18, len: 0.07, col: 0x2a3e66 }, pelv: { t: 0.24, len: 0.04, col: 0xc8d0d8 },
    tail: { kind: 'lunate', len: 0.15, span: 0.17, col: 0x1e3460 }, eye: { t: 0.05, v: 0.3, r: 0.016, iris: 0xd8dce0 },
    finlets: { n: 9, col: 0x3a5280 },
    paint: (t, v) => { let c = shade(0x24467a, 0xe2e8ee, -0.05, 0.3)(v); if (v > -0.55 && t > 0.12 && t < 0.92 && ((t * 26) % 1) < 0.32) c = mix(c, 0x1a3aa0, 0.65); return c; },
  },
  // 大王具足蟲：扁平橢圓、一節一節的淡紫灰硬殼；頭兩側大複眼；寬扇形尾節；底下兩排細腳
  gusoku: {
    tailLen: 0.12, prof: [[0, 0.02, 0.06, 0], [0.06, 0.05, 0.12, 0], [0.3, 0.065, 0.16, 0.004], [0.7, 0.06, 0.15, 0.004], [0.9, 0.04, 0.12, 0], [1, 0.025, 0.1, 0]],
    dorsal: [], anal: [],
    pect: { t: 0.1, len: 0, col: 0xb8b0c0 },
    tail: { kind: 'trunc', len: 0.12, span: 0.1, col: 0xc0b8c8, edge: 0x8a8296, flat: true }, eye: { t: 0.05, v: 0.55, r: 0.03, iris: 0x2a2830 },
    horns: { len: 0.06, col: 0xa89eb4 },
    legs: { n: 7, len: 0.07, col: 0xd8d0dc },
    paint: (t, v) => { if (v < -0.3) return 0xe6e0e8; let c = shade(0xa49cb4, 0xd8d2de, -0.2, 0.5)(v); if (((t * 11) % 1) < 0.14) c = mix(c, 0x6a6278, 0.55); return c; },
  },
  // 虎鯊（鼬鯊）：粗壯、鈍短吻；灰褐背上深色橫紋；白肚；歪尾
  itachizame: {
    tailLen: 0.26, prof: [[0, 0.03, 0.04, -0.006], [0.06, 0.07, 0.075, 0], [0.3, 0.11, 0.095, 0.01], [0.6, 0.08, 0.065, 0], [0.88, 0.03, 0.025, 0], [1, 0.018, 0.016, 0.006]],
    dorsal: [{ t0: 0.3, t1: 0.42, h: 0.13, shape: 'falcate', col: 0x5a5448 }, { t0: 0.74, t1: 0.78, h: 0.03, shape: 'falcate', col: 0x5a5448 }],
    anal: [{ t0: 0.72, t1: 0.76, h: 0.03, shape: 'falcate', col: 0x8a8478 }],
    pect: { t: 0.22, len: 0.18, col: 0x5a5448, v: -0.6 }, pelv: { t: 0.56, len: 0.05, col: 0x8a8478 },
    tail: { kind: 'shark', len: 0.26, span: 0.22, col: 0x5a5448 }, eye: { t: 0.05, v: 0.25, r: 0.014, iris: 0x3a3a30 },
    paint: (t, v) => { if (v < -0.3) return 0xece8e0; let c = shade(0x5e584a, 0x9a9484, -0.15, 0.25)(v); if (v > -0.25 && t > 0.15 && t < 0.95 && Math.sin(t * 60 + Math.sin(v * 3) * 0.8) > 0.6) c = mix(c, 0x2a261e, 0.6); return c; },
  },
  // 長尾鯊（淺海狐鮫）：流線、大眼；藍紫灰背白肚；尾鰭上葉跟身體差不多長
  nitari: {
    tailLen: 0.48, prof: [[0, 0.012, 0.014, -0.004], [0.06, 0.06, 0.055, 0], [0.32, 0.11, 0.085, 0.006], [0.62, 0.08, 0.06, 0], [0.9, 0.025, 0.02, 0.004], [1, 0.016, 0.012, 0.008]],
    dorsal: [{ t0: 0.34, t1: 0.46, h: 0.12, shape: 'falcate', col: 0x4a4a6a }, { t0: 0.82, t1: 0.85, h: 0.02, shape: 'falcate', col: 0x4a4a6a }],
    anal: [{ t0: 0.82, t1: 0.85, h: 0.02, shape: 'falcate', col: 0x8a8aa0 }],
    pect: { t: 0.22, len: 0.2, col: 0x4a4a6a, v: -0.6 }, pelv: { t: 0.58, len: 0.05, col: 0x8a8aa0 },
    tail: { kind: 'thresher', len: 0.48, span: 0.2, col: 0x4a4a6a }, eye: { t: 0.06, v: 0.3, r: 0.026, iris: 0x2a2a3a },
    paint: (t, v) => { if (v < -0.25) return 0xeceef2; return shade(0x4a4a72, 0x9a9ab4, -0.1, 0.2)(v); },
  },
  // 立翅旗魚（白皮旗魚）：最壯碩；粗短尖嘴；石板灰到銀白；胸鰭硬撐開；背鰭低短
  shirokajiki: {
    tailLen: 0.19, prof: [[0, 0.016, 0.013, -0.01], [0.08, 0.085, 0.06, 0], [0.3, 0.125, 0.08, 0], [0.65, 0.08, 0.055, 0], [0.95, 0.02, 0.022, 0], [1, 0.015, 0.018, 0]],
    dorsal: [{ t0: 0.1, t1: 0.18, h: 0.06, shape: 'falcate', col: 0x3a4250 }, { t0: 0.18, t1: 0.6, h: 0.018, shape: 'low', col: 0x3a4250 }, { t0: 0.86, t1: 0.9, h: 0.03, shape: 'falcate', col: 0x3a4250 }],
    anal: [{ t0: 0.58, t1: 0.68, h: 0.05, shape: 'falcate', col: 0xa8b0b8 }],
    pect: { t: 0.17, len: 0.22, col: 0x3a4250, v: -0.15 }, pelv: { t: 0.2, len: 0.06, col: 0x3a4250 },
    tail: { kind: 'lunate', len: 0.19, span: 0.27, col: 0x30384a }, eye: { t: 0.06, v: 0.25, r: 0.02, iris: 0xd0d8e0 }, bill: 0.18, billW: 0.015,
    paint: (t, v) => { let c = shade(0x3a4458, 0xeef0f2, 0.05, 0.3)(v); const bar = (t * 14) % 1; if (t > 0.15 && t < 0.9 && v > -0.3 && bar > 0.42 && bar < 0.52) c = mix(c, 0xb8d0e8, 0.45); return c; },
  },
  // 劍旗魚：又長又扁的劍狀上顎；深褐紫背；高新月形背鰭；大眼；沒有腹鰭
  mekajiki: {
    tailLen: 0.18, prof: [[0, 0.016, 0.014, -0.006], [0.08, 0.08, 0.06, 0], [0.32, 0.11, 0.08, 0], [0.68, 0.07, 0.05, 0], [0.95, 0.018, 0.024, 0], [1, 0.014, 0.02, 0]],
    dorsal: [{ t0: 0.12, t1: 0.24, h: 0.16, shape: 'falcate', col: 0x3a2a3a }, { t0: 0.86, t1: 0.89, h: 0.025, shape: 'falcate', col: 0x3a2a3a }],
    anal: [{ t0: 0.6, t1: 0.68, h: 0.06, shape: 'falcate', col: 0x5a4a5a }],
    pect: { t: 0.18, len: 0.15, col: 0x3a2a3a, v: -0.6 },
    tail: { kind: 'lunate', len: 0.18, span: 0.25, col: 0x2e2232 }, eye: { t: 0.06, v: 0.25, r: 0.032, iris: 0x5a6a7a }, bill: 0.32, billW: 0.018,
    paint: (t, v) => shade(0x3c2a40, 0xb8acb4, -0.25, 0.35)(v),
  },
  // 巨口鯊：圓鈍大頭、寬大嘴（嘴唇內側銀白）；深褐灰身體、淡色肚；歪尾
  megamouth: {
    tailLen: 0.26, prof: [[0, 0.07, 0.07, -0.01], [0.06, 0.1, 0.1, 0], [0.3, 0.12, 0.11, 0.01], [0.6, 0.08, 0.075, 0], [0.88, 0.03, 0.026, 0], [1, 0.018, 0.016, 0.006]],
    dorsal: [{ t0: 0.38, t1: 0.5, h: 0.09, shape: 'falcate', col: 0x3e3832 }, { t0: 0.72, t1: 0.76, h: 0.04, shape: 'falcate', col: 0x3e3832 }],
    anal: [{ t0: 0.72, t1: 0.76, h: 0.03, shape: 'falcate', col: 0x6a6258 }],
    pect: { t: 0.24, len: 0.2, col: 0x3e3832, v: -0.55 }, pelv: { t: 0.58, len: 0.05, col: 0x6a6258 },
    tail: { kind: 'shark', len: 0.26, span: 0.24, col: 0x3e3832 }, eye: { t: 0.06, v: 0.35, r: 0.016, iris: 0x2a2620 },
    paint: (t, v) => {
      if (t < 0.07 && v > -0.35 && v < -0.05) return t < 0.05 ? 0xe8ecef : 0x1a1612; // 寬嘴：唇內一圈銀白
      if (v < -0.35) return 0xc8c0b4;
      return shade(0x3e3832, 0x6a625a, -0.1, 0.3)(v);
    },
  },
  // ---------- 2026-12-01 白天傳說／巨物 10 種 ----------
  // 東星斑：側扁石斑；鮮紅底＋藍色環狀斑；尾新月形
  nanyouhata: {
    tailLen: 0.16, prof: [[0, 0.02, 0.014, -0.012], [0.08, 0.1, 0.05, 0], [0.32, 0.16, 0.065, 0.01], [0.68, 0.12, 0.05, 0], [1, 0.045, 0.022, 0]],
    dorsal: [{ t0: 0.26, t1: 0.52, h: 0.09, shape: 'spiny', col: 0xc04030 }, { t0: 0.52, t1: 0.84, h: 0.07, shape: 'soft', col: 0xd05038 }],
    anal: [{ t0: 0.6, t1: 0.84, h: 0.06, shape: 'soft', col: 0xd05038 }],
    pect: { t: 0.24, len: 0.13, col: 0xe07048 }, pelv: { t: 0.3, len: 0.08, col: 0xd05038 },
    tail: { kind: 'lunate', len: 0.16, span: 0.16, col: 0xb03828 }, eye: { t: 0.08, v: 0.4, r: 0.024, iris: 0xe8c060 },
    paint: (t, v) => {
      let c = shade(0xc23028, 0xf0a090, -0.25, 0.4)(v);
      const st = 0.085, sv = 0.3, gi = Math.floor(t / st), gj = Math.floor((v + 1) / sv);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const i = gi + di, j = gj + dj;
        const cx = (i + hash(i, j, 201)) * st, cy = (j + hash(j, i, 208)) * sv - 1;
        const d = Math.hypot((t - cx) / st, (v - cy) / sv);
        if (t > 0.1 && t < 0.92 && d < 0.4 && d > 0.22) c = 0x3a6ad0;
      }
      return c;
    },
  },
  // 青甘：流線；青藍背、金色縱帶、黃邊深叉尾（沒有紅甘那種過眼暗帶）
  hiramasa: {
    tailLen: 0.2, prof: [[0, 0.01, 0.007, -0.003], [0.1, 0.07, 0.048, 0], [0.35, 0.12, 0.065, 0], [0.72, 0.075, 0.042, 0], [1, 0.02, 0.016, 0]],
    dorsal: [{ t0: 0.28, t1: 0.4, h: 0.04, shape: 'spiny', col: 0x2a5a88 }, { t0: 0.44, t1: 0.86, h: 0.065, shape: 'falcate', col: 0x2a6aa0 }],
    anal: [{ t0: 0.58, t1: 0.86, h: 0.05, shape: 'falcate', col: 0xe8c050 }],
    pect: { t: 0.22, len: 0.13, col: 0x3a6a98 }, pelv: { t: 0.28, len: 0.07, col: 0xe8c050 },
    tail: { kind: 'fork', len: 0.2, span: 0.17, col: 0xe8c040, edge: 0xf0d878 }, eye: { t: 0.075, v: 0.32, r: 0.022, iris: 0xe8e0c8 },
    paint: (t, v) => {
      let c = shade(0x1a4a88, 0xe8eef4, 0.12, 0.28)(v);
      if (Math.abs(v - 0.02) < 0.1 && t > 0.08 && t < 0.9) c = mix(c, 0xf0c028, 0.85);
      return c;
    },
  },
  // 馬頭魚：方頭、大眼、淺粉肉色、長軟背鰭
  amadai: {
    tailLen: 0.16, prof: [[0, 0.055, 0.04, 0.02], [0.08, 0.1, 0.055, 0.03], [0.28, 0.12, 0.055, 0.01], [0.65, 0.09, 0.04, 0], [1, 0.035, 0.02, 0]],
    dorsal: [{ t0: 0.22, t1: 0.38, h: 0.05, shape: 'spiny', col: 0xe8b0a0 }, { t0: 0.38, t1: 0.88, h: 0.12, shape: 'soft', col: 0xf0c8b8 }],
    anal: [{ t0: 0.58, t1: 0.86, h: 0.06, shape: 'soft', col: 0xf0c8b8 }],
    pect: { t: 0.22, len: 0.12, col: 0xf0c8b8 }, pelv: { t: 0.28, len: 0.08, col: 0xe8b0a0 },
    tail: { kind: 'trunc', len: 0.16, span: 0.13, col: 0xe8b0a0, edge: 0xc88878 }, eye: { t: 0.07, v: 0.15, r: 0.038, iris: 0xf0e0c0 },
    paint: (t, v) => {
      let c = shade(0xe8a090, 0xf8e8e0, -0.2, 0.45)(v);
      if (t < 0.16) c = mix(c, 0xf0c8b0, 0.4);
      return c;
    },
  },
  // 石鯛：厚唇、灰白底、寬黑斜帶、尾微凹
  ishidai: {
    tailLen: 0.15, prof: [[0, 0.04, 0.035, -0.02], [0.08, 0.11, 0.07, 0], [0.32, 0.16, 0.08, 0.01], [0.68, 0.12, 0.06, 0], [1, 0.05, 0.028, 0]],
    dorsal: [{ t0: 0.24, t1: 0.5, h: 0.1, shape: 'spiny', col: 0x3a3a38 }, { t0: 0.5, t1: 0.84, h: 0.07, shape: 'soft', col: 0x4a4a48 }],
    anal: [{ t0: 0.58, t1: 0.84, h: 0.06, shape: 'soft', col: 0x4a4a48 }],
    pect: { t: 0.24, len: 0.12, col: 0xd8d4cc }, pelv: { t: 0.3, len: 0.08, col: 0x3a3a38 },
    tail: { kind: 'trunc', len: 0.15, span: 0.13, col: 0x3a3a38, edge: 0x1a1a18 }, eye: { t: 0.08, v: 0.35, r: 0.022, iris: 0xe8e0d0 },
    paint: (t, v) => {
      let c = shade(0xd0ccc4, 0xf4f0e8, -0.2, 0.4)(v);
      if (t < 0.08 && v < 0) c = mix(c, 0xe8e0d8, 0.5); // 厚唇
      const bar = ((t * 1.1 + v * 0.22) * 6) % 1;
      if (t > 0.08 && t < 0.95 && bar > 0.35 && bar < 0.62) c = 0x1a1a18;
      return c;
    },
  },
  // 赤筆：暗紅、側線深縱帶、兩顆犬齒、尾微凹
  akafude: {
    tailLen: 0.17, prof: [[0, 0.018, 0.014, -0.01], [0.08, 0.1, 0.05, 0], [0.32, 0.155, 0.065, 0.01], [0.66, 0.11, 0.048, 0], [1, 0.04, 0.02, 0]],
    dorsal: [{ t0: 0.24, t1: 0.5, h: 0.08, shape: 'spiny', col: 0x8a2018 }, { t0: 0.5, t1: 0.82, h: 0.07, shape: 'soft', col: 0xa02820 }],
    anal: [{ t0: 0.6, t1: 0.82, h: 0.06, shape: 'soft', col: 0xa02820 }],
    pect: { t: 0.24, len: 0.14, col: 0xc04030 }, pelv: { t: 0.3, len: 0.08, col: 0xa02820 },
    tail: { kind: 'trunc', len: 0.17, span: 0.13, col: 0x8a2018, edge: 0x4a100c }, eye: { t: 0.08, v: 0.38, r: 0.024, iris: 0xe0a040 },
    teeth: { n: 4, len: 0.035, col: 0xf0ece4 },
    paint: (t, v) => {
      let c = shade(0x8a1810, 0xd06050, -0.25, 0.4)(v);
      if (Math.abs(v - 0.05) < 0.08 && t > 0.12 && t < 0.92) c = mix(c, 0x4a0c08, 0.7);
      return c;
    },
  },
  // 灰鯖鯊：尖吻魚雷、鐵青背雪白肚、新月尾、細長牙
  aozame: {
    tailLen: 0.2, prof: [[0, 0.012, 0.012, -0.004], [0.08, 0.055, 0.05, 0], [0.32, 0.1, 0.085, 0.006], [0.65, 0.07, 0.055, 0], [0.92, 0.022, 0.02, 0.004], [1, 0.014, 0.012, 0.006]],
    dorsal: [{ t0: 0.32, t1: 0.46, h: 0.14, shape: 'falcate', col: 0x3a4a5a }, { t0: 0.72, t1: 0.76, h: 0.035, shape: 'falcate', col: 0x3a4a5a }],
    anal: [{ t0: 0.72, t1: 0.76, h: 0.03, shape: 'falcate', col: 0x8a9aa8 }],
    pect: { t: 0.2, len: 0.2, col: 0x3a4a5a, v: -0.45 }, pelv: { t: 0.52, len: 0.05, col: 0x8a9aa8 },
    tail: { kind: 'lunate', len: 0.2, span: 0.24, col: 0x2a3a48 }, eye: { t: 0.06, v: 0.22, r: 0.02, iris: 0x101218 },
    teeth: { n: 8, len: 0.028, col: 0xf4f0ea },
    paint: (t, v) => { if (v < -0.2) return 0xf4f6f8; return shade(0x3a4e62, 0xc8d4de, -0.05, 0.22)(v); },
  },
  // 大青鯊：細長、尖吻、亮藍側面、胸鰭又長又尖、歪尾
  yoshikiri: {
    tailLen: 0.24, prof: [[0, 0.01, 0.01, -0.003], [0.08, 0.045, 0.04, 0], [0.3, 0.08, 0.065, 0.004], [0.62, 0.055, 0.042, 0], [0.9, 0.02, 0.016, 0.004], [1, 0.012, 0.01, 0.006]],
    dorsal: [{ t0: 0.34, t1: 0.46, h: 0.1, shape: 'falcate', col: 0x1a3a88 }, { t0: 0.74, t1: 0.78, h: 0.03, shape: 'falcate', col: 0x1a3a88 }],
    anal: [{ t0: 0.74, t1: 0.78, h: 0.025, shape: 'falcate', col: 0x6a8ab8 }],
    pect: { t: 0.2, len: 0.28, col: 0x1a3a88, v: -0.35 }, pelv: { t: 0.54, len: 0.045, col: 0x6a8ab8 },
    tail: { kind: 'shark', len: 0.24, span: 0.2, col: 0x1a3a88 }, eye: { t: 0.055, v: 0.22, r: 0.016, iris: 0x0c1018 },
    paint: (t, v) => {
      if (v < -0.25) return 0xe8eef4;
      let c = shade(0x14306a, 0x4a88d0, 0.05, 0.28)(v);
      if (Math.abs(v - 0.05) < 0.18 && t > 0.1 && t < 0.9) c = mix(c, 0x5aa0e8, 0.55);
      return c;
    },
  },
  // 鞍帶石斑：粗短、大嘴、深色斑塊、尾柄鞍狀黑帶
  kue: {
    tailLen: 0.14, prof: [[0, 0.055, 0.05, -0.03], [0.08, 0.14, 0.12, 0], [0.32, 0.2, 0.15, 0.02], [0.65, 0.15, 0.11, 0], [0.88, 0.08, 0.055, 0], [1, 0.05, 0.035, 0]],
    dorsal: [{ t0: 0.26, t1: 0.86, h: 0.09, shape: 'spiny', col: 0x4a4030, spots: 0x1a1610 }],
    anal: [{ t0: 0.6, t1: 0.86, h: 0.08, shape: 'soft', col: 0x4a4030, spots: 0x1a1610 }],
    pect: { t: 0.24, len: 0.16, col: 0x5a5040 }, pelv: { t: 0.3, len: 0.1, col: 0x4a4030 },
    tail: { kind: 'round', len: 0.14, span: 0.12, col: 0x3a3228 }, eye: { t: 0.08, v: 0.4, r: 0.022, iris: 0xc8a050 },
    paint: (t, v) => {
      if (t > 0.82 && t < 0.96 && v > -0.2) return 0x12100c; // 尾柄鞍帶
      let c = shade(0x5a5040, 0x9a8e78, -0.4, 0.4)(v);
      const b = Math.sin(t * 14 + Math.sin(v * 6) * 1.8) * Math.sin(v * 7 + t * 8);
      if (b > 0.28 && t > 0.08 && t < 0.82) c = mix(c, 0x1e1a14, 0.75);
      return c;
    },
  },
  // 公牛鯊：鈍短吻、小眼、高三角背鰭、灰褐
  ushizame: {
    tailLen: 0.24, prof: [[0, 0.05, 0.055, -0.006], [0.07, 0.09, 0.09, 0], [0.3, 0.12, 0.1, 0.01], [0.6, 0.085, 0.07, 0], [0.88, 0.03, 0.026, 0], [1, 0.018, 0.016, 0.006]],
    dorsal: [{ t0: 0.3, t1: 0.44, h: 0.18, shape: 'falcate', col: 0x5a5448 }, { t0: 0.7, t1: 0.75, h: 0.04, shape: 'falcate', col: 0x5a5448 }],
    anal: [{ t0: 0.7, t1: 0.75, h: 0.035, shape: 'falcate', col: 0x8a8478 }],
    pect: { t: 0.22, len: 0.18, col: 0x5a5448, v: -0.55 }, pelv: { t: 0.55, len: 0.05, col: 0x8a8478 },
    tail: { kind: 'shark', len: 0.24, span: 0.22, col: 0x5a5448 }, eye: { t: 0.05, v: 0.2, r: 0.012, iris: 0x1a1814 },
    paint: (t, v) => { if (v < -0.3) return 0xe8e4dc; return shade(0x5a5448, 0x9a9488, -0.1, 0.25)(v); },
  },
  // 錐齒鯊：額後斜、長牙外露、青銅灰銹斑、兩枚背鰭差不多大
  shirowani: {
    tailLen: 0.26, prof: [[0, 0.03, 0.04, 0.02], [0.08, 0.08, 0.07, 0.01], [0.3, 0.11, 0.09, 0.008], [0.62, 0.08, 0.065, 0], [0.88, 0.03, 0.025, 0], [1, 0.018, 0.016, 0.006]],
    dorsal: [{ t0: 0.28, t1: 0.4, h: 0.11, shape: 'falcate', col: 0x6a5a40 }, { t0: 0.62, t1: 0.74, h: 0.1, shape: 'falcate', col: 0x6a5a40 }],
    anal: [{ t0: 0.66, t1: 0.74, h: 0.04, shape: 'falcate', col: 0x9a8a70 }],
    pect: { t: 0.22, len: 0.18, col: 0x6a5a40, v: -0.5 }, pelv: { t: 0.5, len: 0.05, col: 0x9a8a70 },
    tail: { kind: 'shark', len: 0.26, span: 0.22, col: 0x6a5a40 }, eye: { t: 0.06, v: 0.28, r: 0.016, iris: 0x2a2418 },
    teeth: { n: 12, len: 0.045, col: 0xf4f0e8 },
    paint: (t, v) => {
      if (v < -0.3) return 0xe8e0d4;
      let c = shade(0x6a5a40, 0xb0a080, -0.1, 0.3)(v);
      if (t > 0.12 && t < 0.9 && v > -0.25 && spot(t, v, 0.07, 0.26, 0.28, 221)) c = mix(c, 0x8a4a28, 0.55);
      return c;
    },
  },
};
// ---- 2026-12-06 魚群湧現限定：沿用相近魚種的參數化模型，只改體形比例、鰭與顏色 ----
// 四破（藍圓鰺）：竹莢魚的身形再細長一點、近圓筒；藍綠背、銀白肚；鰓蓋小黑點；背鰭臀鰭後各一枚小離鰭；尾鰭淡黃帶暗
S.muroaji = {
  ...S.aji,
  prof: [[0, 0.006, 0.006, -0.004], [0.1, 0.05, 0.042, 0], [0.35, 0.088, 0.066, 0], [0.7, 0.058, 0.044, 0], [1, 0.02, 0.016, 0]],
  tail: { kind: 'fork', len: 0.2, span: 0.15, col: 0xb8a860 }, finlets: { n: 1, col: 0x8a96a2 },
  paint: (t, v) => { if (t > 0.15 && t < 0.19 && v > 0.42 && v < 0.62) return 0x101418; let c = shade(0x2f6f78, 0xe8ecf0, 0.12, 0.28)(v); if (Math.abs(v - 0.12) < 0.06 && t > 0.2 && t < 0.85) c = mix(c, 0x9fd0d8, 0.35); return c; },
};
// 長鰭鮪：黃鰭鮪的身形；胸鰭特別長（過第二背鰭）；第二背鰭、臀鰭短而暗；離鰭暗黃；尾鰭後緣白
S.binnaga = {
  ...S.kihada,
  dorsal: [{ t0: 0.28, t1: 0.44, h: 0.07, shape: 'spiny', col: 0x14204a }, { t0: 0.5, t1: 0.58, h: 0.09, shape: 'falcate', col: 0x2a3450 }],
  anal: [{ t0: 0.56, t1: 0.64, h: 0.08, shape: 'falcate', col: 0xc8ccd4 }],
  pect: { t: 0.24, len: 0.34, col: 0x14204a, v: -0.05 },
  tail: { kind: 'lunate', len: 0.19, span: 0.24, col: 0x18244a, edge: 0xf2f4f6 },
  finlets: { n: 8, col: 0xb8a048 },
  paint: (t, v) => { let c = shade(0x0e1c44, 0xe2e6ec, 0.12, 0.22)(v); if (Math.abs(v - 0.1) < 0.07 && t > 0.1 && t < 0.85) c = mix(c, 0x5a78b8, 0.35); return c; },
};
// 絲鯊：灰鯖鯊的身形；吻較圓長；第一背鰭較低、第二背鰭小而拖長尖角；胸鰭長窄；銅灰背白肚；不露牙
S.kurotogari = {
  ...S.aozame,
  dorsal: [{ t0: 0.36, t1: 0.48, h: 0.1, shape: 'falcate', col: 0x4a4a50 }, { t0: 0.72, t1: 0.8, h: 0.03, shape: 'falcate', col: 0x4a4a50 }],
  pect: { t: 0.2, len: 0.26, col: 0x44464c, v: -0.45 },
  tail: { kind: 'shark', len: 0.22, span: 0.2, col: 0x3e4046 },
  teeth: undefined,
  paint: (t, v) => { if (v < -0.22) return 0xf0f0ee; let c = shade(0x4a4850, 0xb4b0aa, -0.05, 0.24)(v); if (v > 0.1 && t > 0.1 && t < 0.85) c = mix(c, 0x6a5a48, 0.18); return c; },
};
// ---- 2026-12-11 新魚種 20 種 ----
// 虱目魚：修長紡錘形、小嘴、大眼（脂眼瞼）；橄欖藍灰背、亮銀身；單一三角背鰭在身體中段；尾鰭又大又深叉
S.sabahii = {
  tailLen: 0.25, prof: [[0, 0.008, 0.006, -0.003], [0.1, 0.06, 0.04, 0], [0.38, 0.098, 0.055, 0.004], [0.72, 0.062, 0.034, 0], [1, 0.02, 0.015, 0]],
  dorsal: [{ t0: 0.4, t1: 0.53, h: 0.1, shape: 'falcate', col: 0x8a98a2 }], anal: [{ t0: 0.78, t1: 0.88, h: 0.035, shape: 'falcate', col: 0xd0d8dc }],
  pect: { t: 0.2, len: 0.1, col: 0xa8b4bc, v: -0.55 }, pelv: { t: 0.5, len: 0.07, col: 0xd8dee2 },
  tail: { kind: 'fork', len: 0.23, span: 0.21, col: 0x9aa6b0, edge: 0x6a7680 }, eye: { t: 0.07, v: 0.22, r: 0.026, iris: 0xe6ecf0 },
  paint: (t, v) => { let c = shade(0x5e7482, 0xeef2f4, 0.25, 0.3)(v); if (t < 0.12 && v > -0.4) c = mix(c, 0xc8d4dc, 0.35); return c; },
};
// 吳郭魚（尼羅口孵魚）：體高側扁、厚唇；灰橄欖色、淡淡的暗色橫帶；長背鰭有黑白小斑紋；喉部和胸鰭帶紅；尾鰭截形、一條條暗色直紋
S.izumidai = {
  tailLen: 0.17, prof: [[0, 0.022, 0.014, -0.016], [0.08, 0.1, 0.045, 0], [0.32, 0.165, 0.06, 0.012], [0.65, 0.13, 0.05, 0.004], [0.9, 0.06, 0.025, 0], [1, 0.05, 0.02, 0]],
  dorsal: [{ t0: 0.2, t1: 0.6, h: 0.08, shape: 'spiny', col: 0x6e7670, spots: 0x464c48 }, { t0: 0.6, t1: 0.88, h: 0.1, shape: 'soft', col: 0x7e867e, spots: 0xd8dcd4 }],
  anal: [{ t0: 0.64, t1: 0.88, h: 0.085, shape: 'soft', col: 0x6a706c, spots: 0xc8ccc4 }],
  pect: { t: 0.27, len: 0.14, col: 0xd89088 }, pelv: { t: 0.3, len: 0.12, col: 0x4e5458 },
  tail: { kind: 'trunc', len: 0.17, span: 0.13, col: 0x737b74 }, eye: { t: 0.1, v: 0.35, r: 0.028, iris: 0xd8c070 },
  paint: (t, v) => {
    if (t < 0.03 && v < 0.2) return 0x8a7a78; // 厚唇
    let c = shade(0x6e7a70, 0xdcdcd0, -0.25, 0.45)(v);
    if (t > 0.18 && t < 0.95 && v > -0.5 && Math.sin((t - 0.18) * Math.PI * 2 / 0.1) > 0.6) c = mix(c, 0x3e4640, 0.3);
    if (t < 0.24 && v < -0.2) c = mix(c, 0xd88a80, 0.45);
    if (((t * 30) % 1) < 0.12 && v > -0.6) c = mix(c, 0x4a524c, 0.18);
    return c;
  },
};
// 青花魚（白腹鯖）：魚雷形；藍綠背上密密的暗色波浪斜紋、銀白肚；兩個背鰭分得很開，後面一排小離鰭；尾深叉
S.saba = {
  tailLen: 0.18, prof: [[0, 0.008, 0.006, -0.004], [0.1, 0.062, 0.046, 0], [0.38, 0.096, 0.07, 0], [0.72, 0.058, 0.044, 0], [0.95, 0.013, 0.015, 0], [1, 0.011, 0.013, 0]],
  dorsal: [{ t0: 0.28, t1: 0.42, h: 0.055, shape: 'spiny', col: 0x5a6c66 }, { t0: 0.56, t1: 0.63, h: 0.04, shape: 'falcate', col: 0x9aa47a }],
  anal: [{ t0: 0.6, t1: 0.66, h: 0.035, shape: 'falcate', col: 0xd8dcd4 }],
  pect: { t: 0.22, len: 0.09, col: 0x3e4e52 }, pelv: { t: 0.27, len: 0.05, col: 0xe0e4e0 },
  tail: { kind: 'fork', len: 0.18, span: 0.15, col: 0x34444a }, eye: { t: 0.075, v: 0.3, r: 0.026, iris: 0xe2e6e2 },
  finlets: { n: 5, col: 0x7a8a78 },
  paint: (t, v) => {
    let c = shade(0x2c6870, 0xf0f2f0, 0.12, 0.22)(v);
    if (v > 0.15 && t > 0.12 && t < 0.92 && Math.sin(t * 38 + v * 5 + Math.sin(v * 6 + t * 14) * 1.1) > 0.45) c = mix(c, 0x16282e, 0.75);
    return c;
  },
};
// 黑毛（瓜子鱲）：橢圓形、小嘴；暗灰橄欖色，每片鱗中間一個黑點排成一列列；大眼帶一點藍；尾鰭淺叉
S.mejina = {
  tailLen: 0.17, prof: [[0, 0.014, 0.009, -0.01], [0.08, 0.1, 0.042, 0.004], [0.32, 0.152, 0.06, 0.01], [0.66, 0.118, 0.046, 0], [0.92, 0.05, 0.022, 0], [1, 0.044, 0.018, 0]],
  dorsal: [{ t0: 0.24, t1: 0.52, h: 0.055, shape: 'spiny', col: 0x3a403e }, { t0: 0.52, t1: 0.85, h: 0.068, shape: 'soft', col: 0x3e4442 }],
  anal: [{ t0: 0.6, t1: 0.85, h: 0.07, shape: 'soft', col: 0x3a403e }],
  pect: { t: 0.26, len: 0.13, col: 0x5e6462 }, pelv: { t: 0.3, len: 0.08, col: 0x2e3230 },
  tail: { kind: 'fork', len: 0.17, span: 0.13, col: 0x3a403e }, eye: { t: 0.09, v: 0.35, r: 0.03, iris: 0x4a6a8a },
  paint: (t, v) => {
    let c = shade(0x4a524e, 0xaab0aa, -0.35, 0.5)(v);
    if (t > 0.12 && t < 0.95 && ((t * 40) % 1) < 0.38 && (((v + 1) * 8) % 1) < 0.38) c = mix(c, 0x1e2220, 0.32);
    return c;
  },
};
// 透抽（劍尖槍烏賊）：細長的外套膜，尾端一對菱形鰭（約佔外套膜一半）；半透明白底布滿紅紫色小色素點；腕短、2 隻觸腕
S.yariika = {
  tailLen: 0, prof: [[0, 0.006, 0.006, 0], [0.05, 0.034, 0.036, 0], [0.3, 0.06, 0.064, 0], [0.62, 0.07, 0.074, 0], [0.7, 0.06, 0.064, 0], [0.75, 0.044, 0.046, 0], [0.82, 0.056, 0.06, 0], [1, 0.036, 0.038, 0]],
  dorsal: [], anal: [],
  pect: { t: 0.9, len: 0, col: 0xeadcdc },
  tail: { kind: 'none', len: 0, span: 0, col: 0xeadcdc }, eye: { t: 0.82, v: 0.2, r: 0.03, iris: 0xc8d0d8 },
  sideFin: { t0: 0.0, t1: 0.44, w: 0.13, col: 0xe8d4d6, edge: 0xf2e4e6, rhomb: 0.7 },
  arms: { n: 8, len: 0.18, tent: 0.32, col: 0xeedede, tip: 0xc898a8, th: 0.013, seg: 5 },
  paint: (t, v, r) => {
    let c = shade(0xe2ccd0, 0xf6f0f0, -0.2, 0.5)(v);
    if (v > -0.5 && r < (v > 0 ? 0.42 : 0.22)) c = mix(c, r < 0.14 ? 0x7a2a48 : 0xb04a6a, 0.7);
    return c;
  },
};
// 剝皮魚（細鱗單棘魨）：側扁的菱形身體、尖吻小嘴；眼睛上方一根長硬棘；背鰭臀鰭又長又軟；粉褐色帶一條條深色短紋；扇形圓尾
S.kawahagi = {
  tailLen: 0.17, prof: [[0, 0.008, 0.005, 0.004], [0.1, 0.06, 0.02, 0.01], [0.32, 0.14, 0.04, 0.012], [0.52, 0.158, 0.042, 0], [0.76, 0.088, 0.03, -0.006], [0.95, 0.034, 0.015, 0], [1, 0.034, 0.014, 0]],
  dorsal: [{ t0: 0.17, t1: 0.2, h: 0.11, shape: 'falcate', col: 0x5a4446 }, { t0: 0.5, t1: 0.82, h: 0.06, shape: 'soft', col: 0xd8c8a6 }],
  anal: [{ t0: 0.52, t1: 0.82, h: 0.06, shape: 'soft', col: 0xd8c8a6 }],
  pect: { t: 0.26, len: 0.05, col: 0xd8c8b0, v: 0 }, pelv: { t: 0.46, len: 0.04, col: 0x5a4446 },
  tail: { kind: 'round', len: 0.17, span: 0.09, col: 0xb8a088 }, eye: { t: 0.2, v: 0.38, r: 0.022, iris: 0x8a7a5a },
  paint: (t, v, r) => {
    let c = shade(0xc29a92, 0xeadcd4, -0.3, 0.5)(v);
    if (t > 0.08 && t < 0.95 && v > -0.75 && r < 0.3) c = mix(c, 0x3e2a30, 0.72);
    return c;
  },
};
// 飛魚（燕鰩）：細長近圓筒；胸鰭大得像翅膀、腹鰭也很大；深藍背、銀白肚；尾鰭深叉、下葉比上葉長
S.tobiuo = {
  tailLen: 0.2, prof: [[0, 0.01, 0.008, -0.004], [0.08, 0.046, 0.04, 0], [0.3, 0.062, 0.052, 0.004], [0.7, 0.046, 0.036, 0], [1, 0.02, 0.016, 0]],
  dorsal: [{ t0: 0.62, t1: 0.82, h: 0.055, shape: 'soft', col: 0x8a9cae }], anal: [{ t0: 0.68, t1: 0.82, h: 0.03, shape: 'soft', col: 0xd8dee4 }],
  pect: { t: 0.2, len: 0, col: 0xb8c4d0 },
  tail: { kind: 'fork', len: 0.2, span: 0.13, col: 0x7a8ea4, lowerLobe: 1.3 }, eye: { t: 0.055, v: 0.3, r: 0.03, iris: 0xe0e6ea },
  fans: [{ t: 0.2, v: 0.35, len: 0.45, col: 0xe6ecf2, ray: 0xc6d0da, tilt: 0.8, open: [0.12, 0.95] }, { t: 0.56, v: -0.7, len: 0.2, col: 0xd8e0e8, ray: 0xb8c4d0, tilt: -0.25, open: [0.18, 0.95] }],
  paint: (t, v) => shade(0x1c3868, 0xeef2f6, 0.05, 0.12)(v),
};
// 白鯧（銀鯧）：又高又扁的菱形身體、圓鈍小嘴；全身亮銀；背鰭臀鰭前段長成鐮刀；沒有腹鰭；尾鰭深叉、下葉比較長
S.managatsuo = {
  tailLen: 0.22, prof: [[0, 0.032, 0.01, 0], [0.06, 0.13, 0.028, 0.01], [0.3, 0.25, 0.05, 0.01], [0.55, 0.2, 0.045, 0], [0.85, 0.06, 0.02, 0], [1, 0.03, 0.012, 0]],
  dorsal: [{ t0: 0.4, t1: 0.78, h: 0.18, shape: 'falcate', col: 0xb8c2cc }], anal: [{ t0: 0.4, t1: 0.78, h: 0.18, shape: 'falcate', col: 0xc8d0d8 }],
  pect: { t: 0.26, len: 0.17, col: 0xc8d0d8, v: -0.1 },
  tail: { kind: 'fork', len: 0.22, span: 0.18, col: 0xb8c2cc, lowerLobe: 1.22 }, eye: { t: 0.08, v: 0.2, r: 0.02, iris: 0xd8dce0 },
  paint: (t, v) => { let c = shade(0x9aa8b6, 0xf2f4f6, 0.1, 0.5)(v); if (spot(t, v, 0.03, 0.1, 0.2, 263)) c = mix(c, 0x8a96a4, 0.2); return c; },
};
// 鸚哥魚（藍點鸚哥魚）：長橢圓；癒合成鳥喙的牙；藍綠色身體、每片鱗鑲粉紅邊；臉頰粉橘帶綠紋；新月形尾、上下葉延長
S.budai = {
  tailLen: 0.18, prof: [[0, 0.022, 0.016, -0.01], [0.08, 0.1, 0.055, 0], [0.35, 0.135, 0.066, 0.006], [0.7, 0.104, 0.05, 0], [0.92, 0.05, 0.025, 0], [1, 0.045, 0.02, 0]],
  dorsal: [{ t0: 0.22, t1: 0.86, h: 0.045, shape: 'low', col: 0xc86a9a }], anal: [{ t0: 0.62, t1: 0.86, h: 0.045, shape: 'low', col: 0x3a6ac0 }],
  pect: { t: 0.25, len: 0.12, col: 0x4aa8b0 }, pelv: { t: 0.3, len: 0.07, col: 0x3a6ac0 },
  tail: { kind: 'lunate', len: 0.18, span: 0.15, col: 0x2a8a9a, edge: 0x7a4ab0 }, eye: { t: 0.11, v: 0.38, r: 0.022, iris: 0xe0a040 },
  beak: 0x5ad0c0,
  paint: (t, v, r) => {
    if (t < 0.2) {
      let c = mix(0xe8a070, 0xd88a90, ss(-0.4, 0.4, v));
      if (Math.abs(v - (0.15 - t * 2.2)) < 0.07 || Math.abs(v - (-0.25 - t * 1.5)) < 0.06) c = 0x2aa898;
      return c;
    }
    let c = shade(0x1e8a78, 0x5ac0a0, -0.3, 0.5)(v);
    if (r < 0.28) c = mix(c, 0xe8909a, 0.38);
    return c;
  },
};
// 月魚（斑點月魚）：圓盤一樣的側扁身體；背鰭前段高高的鐮刀、後面又低又長；胸鰭水平伸出、腹鰭細長，鰭全是朱紅；身體玫瑰紅到粉、背帶鋼藍紫，滿身白點；金色眼圈
S.akamanbou = {
  tailLen: 0.17, prof: [[0, 0.03, 0.014, 0], [0.05, 0.15, 0.04, 0.012], [0.3, 0.3, 0.072, 0.012], [0.6, 0.26, 0.062, 0], [0.88, 0.08, 0.026, 0], [1, 0.034, 0.014, 0]],
  dorsal: [{ t0: 0.2, t1: 0.34, h: 0.2, shape: 'falcate', col: 0xd8281e }, { t0: 0.34, t1: 0.86, h: 0.035, shape: 'low', col: 0xd8281e }],
  anal: [{ t0: 0.58, t1: 0.86, h: 0.035, shape: 'low', col: 0xd8281e }],
  pect: { t: 0.38, len: 0.18, col: 0xe02a20, v: 0.05 }, pelv: { t: 0.42, len: 0.22, col: 0xe02a20 },
  tail: { kind: 'fork', len: 0.17, span: 0.17, col: 0xd8281e }, eye: { t: 0.08, v: 0.32, r: 0.036, iris: 0xe8c040 },
  paint: (t, v, r) => {
    if (t < 0.035) return 0xd8281e;
    let c = mix(0xf0a8a0, 0xd8505a, ss(-0.6, 0.2, v));
    c = mix(c, 0x6a6898, ss(0.55, 0.95, v));
    if (t > 0.04 && r < 0.16) c = mix(c, 0xf6f2ea, 0.75);
    return c;
  },
};
// 曲紋唇魚（蘇眉）：巨大；額頭隆起像一顆瘤、嘴唇很厚；綠色身體上滿是彎曲的暗色細紋，頭部偏藍綠、眼睛後面有兩條斜紋；圓尾
S.meganemochi = {
  tailLen: 0.15, prof: [[0, 0.04, 0.03, -0.05], [0.05, 0.11, 0.055, -0.02], [0.14, 0.2, 0.07, 0.03], [0.24, 0.23, 0.08, 0.035], [0.45, 0.22, 0.08, 0.012], [0.72, 0.15, 0.058, 0], [0.9, 0.072, 0.034, 0], [1, 0.06, 0.03, 0]],
  dorsal: [{ t0: 0.28, t1: 0.62, h: 0.05, shape: 'low', col: 0x3e7a5a }, { t0: 0.62, t1: 0.88, h: 0.1, shape: 'soft', col: 0x3e7a5a }],
  anal: [{ t0: 0.64, t1: 0.88, h: 0.09, shape: 'soft', col: 0x3e7a5a }],
  pect: { t: 0.27, len: 0.15, col: 0x5e9a72 }, pelv: { t: 0.31, len: 0.1, col: 0x4a845e },
  tail: { kind: 'round', len: 0.15, span: 0.12, col: 0x4a7a5a }, eye: { t: 0.1, v: 0.2, r: 0.017, iris: 0xd8a040 },
  paint: (t, v, r) => {
    if (t < 0.04 && v < 0.2) return 0x6a9a96; // 厚唇
    if (t < 0.22) {
      let c = mix(0x3e8496, 0x5a9a82, ss(0.14, 0.22, t));
      if (v > -0.2 && v < 0.5 && Math.abs(v - 0.12 + (t - 0.1) * 2.2) < 0.06) c = mix(c, 0x1e3a44, 0.75); // 眼後斜紋
      if (v > -0.2 && v < 0.3 && Math.abs(v + 0.12 + (t - 0.1) * 2.2) < 0.05) c = mix(c, 0x1e3a44, 0.75);
      return c;
    }
    let c = shade(0x4e8e62, 0x86b486, -0.4, 0.5)(v);
    if (r < 0.2) c = mix(c, 0x24462e, 0.45);
    else if (r > 0.85) c = mix(c, 0xa8d0a0, 0.3);
    return c;
  },
};
// 大眼海鰱：長橢圓側扁、下巴往上翹的大嘴、眼睛特別大；全身亮銀、大鱗片；背鰭最後一根鰭條拉成長絲；尾鰭又大又深叉
S.tarpon = {
  tailLen: 0.22, prof: [[0, 0.03, 0.016, 0.022], [0.06, 0.085, 0.036, 0.01], [0.3, 0.13, 0.05, 0.006], [0.7, 0.085, 0.035, 0], [0.95, 0.035, 0.016, 0], [1, 0.03, 0.014, 0]],
  dorsal: [{ t0: 0.44, t1: 0.56, h: 0.1, shape: 'falcate', col: 0x7a8a8e }, { t0: 0.55, t1: 0.56, h: 0.13, shape: 'ribbon', col: 0x8a9a9e }],
  anal: [{ t0: 0.66, t1: 0.8, h: 0.06, shape: 'falcate', col: 0xc8d0d4 }],
  pect: { t: 0.2, len: 0.1, col: 0xc8d0d4, v: -0.6 }, pelv: { t: 0.42, len: 0.07, col: 0xd8dee2 },
  tail: { kind: 'fork', len: 0.22, span: 0.2, col: 0x8a9aa2, edge: 0x5a6a72 }, eye: { t: 0.07, v: 0.3, r: 0.04, iris: 0xd0d8e0 },
  paint: (t, v) => {
    if (t < 0.08 && Math.abs(v - (-0.15 + t * 4)) < 0.07) return 0x2a3236; // 往上翹的嘴縫
    let c = shade(0x4e6a6e, 0xeef2f4, 0.25, 0.35)(v);
    if (((t * 20) % 1) < 0.1 || (((v + 1) * 5) % 1) < 0.08) c = mix(c, 0x6a7a80, 0.28);
    return c;
  },
};
// 犁頭鰩（大吻犁頭鰩）：前半身像扁平的楔子、尖吻；後半身像鯊魚，兩個高高的背鰭、鯊魚尾；背面橄欖灰帶白點，腹面白
S.sakatazame = {
  tailLen: 0.2, prof: [[0, 0.006, 0.008, -0.004], [0.08, 0.02, 0.06, -0.004], [0.2, 0.04, 0.14, 0], [0.3, 0.055, 0.13, 0.004], [0.38, 0.062, 0.07, 0.01], [0.65, 0.05, 0.04, 0.008], [0.9, 0.024, 0.02, 0.006], [1, 0.018, 0.014, 0.008]],
  dorsal: [{ t0: 0.38, t1: 0.48, h: 0.13, shape: 'falcate', col: 0x7a7660 }, { t0: 0.7, t1: 0.78, h: 0.09, shape: 'falcate', col: 0x7a7660 }],
  anal: [],
  pect: { t: 0.3, len: 0, col: 0x7a7660 }, pelv: { t: 0.44, len: 0.08, col: 0x8a8670 },
  tail: { kind: 'shark', len: 0.2, span: 0.13, col: 0x7a7660 }, eye: { t: 0.13, v: 0.88, r: 0.012, iris: 0x5a5440 },
  paint: (t, v) => {
    if (v < -0.1) return 0xf0ece2;
    let c = shade(0x7e7a62, 0xa8a48a, 0.2, 0.5)(v);
    if (t > 0.1 && spot(t, v, 0.04, 0.22, 0.2, 281)) c = 0xeae6da;
    return c;
  },
};
// 大魣（巨魣）：比金梭魚粗壯；下巴突出、滿嘴利牙；鐵灰背、銀身，上半身一排排暗色斜橫帶，後半身下方散著黑斑；尾鰭深叉、黑色帶白尖
S.onikamasu = {
  tailLen: 0.16, prof: [[0, 0.008, 0.006, -0.008], [0.06, 0.042, 0.032, 0], [0.3, 0.072, 0.05, 0], [0.7, 0.058, 0.04, 0], [0.95, 0.018, 0.016, 0], [1, 0.015, 0.013, 0]],
  dorsal: [{ t0: 0.36, t1: 0.44, h: 0.05, shape: 'spiny', col: 0x3a4850 }, { t0: 0.66, t1: 0.74, h: 0.045, shape: 'falcate', col: 0x3a4850 }],
  anal: [{ t0: 0.66, t1: 0.74, h: 0.04, shape: 'falcate', col: 0x3a4850 }],
  pect: { t: 0.2, len: 0.08, col: 0x6a7880 }, pelv: { t: 0.4, len: 0.05, col: 0x6a7880 },
  tail: { kind: 'fork', len: 0.16, span: 0.13, col: 0x262e34, edge: 0xe8ecee }, eye: { t: 0.07, v: 0.35, r: 0.02, iris: 0xd8dce0 },
  teeth: { n: 8, len: 0.016, col: 0xf4f2ec, t: 0.04, y: -0.006 },
  paint: (t, v) => {
    let c = shade(0x34464e, 0xeef2f4, 0.15, 0.25)(v);
    if (v > 0.1 && t > 0.15 && t < 0.88 && ((t * 20 + (v - 0.1) * 0.6) % 1) < 0.32) c = mix(c, 0x1e282e, 0.72);
    if (v < 0.05 && t > 0.45 && t < 0.95 && spot(t, v, 0.06, 0.24, 0.2, 283)) c = 0x14181a;
    return c;
  },
};
// 鸚鵡螺：頭足類的活化石；捲起來的殼（米白底、上半有紅褐色放射條紋），殼口伸出帶白點的褐色頭罩、一圈細細的觸手；眼睛像針孔
S.oumugai = {
  tailLen: 0, prof: [[0, 0.2, 0.2, 0.3], [0.3, 0.24, 0.24, 0.27], [0.65, 0.21, 0.22, 0.17], [0.88, 0.15, 0.17, 0.1], [1, 0.11, 0.13, 0.06]],
  dorsal: [], anal: [],
  pect: { t: 0.9, len: 0, col: 0xe8dcc8 },
  tail: { kind: 'none', len: 0, span: 0, col: 0xe8dcc8 }, eye: { t: 0.62, v: -0.1, r: 0.05, iris: 0xd8d4c8 },
  arms: { n: 10, len: 0.62, tent: 0, col: 0xf2ebe0, tip: 0xe4d8c4, th: 0.016, spread: 0.08, seg: 4 },
  shell: { x: 0.78, y: 0.12, r: 0.72, grow: 3, turns: 2.6, end: Math.PI * 0.88, width: 0.6, col: 0xf0e6d2, stripe: 0x9a4a28, inner: 0x2a1e18 },
  paint: (t, v) => {
    if (v > 0.25) { let c = 0xb0683a; if (spot(t, v, 0.06, 0.16, 0.25, 291)) c = 0xf4e8d8; return c; }
    return shade(0xd8ccb8, 0xf2ece2, -0.3, 0.5)(v);
  },
};
// 大白鯊：粗壯的魚雷形、圓錐形的吻；灰背白肚、交界線分明（不規則）；三角形大背鰭；胸鰭尖端黑；幾乎上下對稱的新月尾；露出三角形的牙
S.hohojiro = {
  tailLen: 0.22, prof: [[0, 0.02, 0.02, -0.006], [0.07, 0.076, 0.07, 0], [0.32, 0.128, 0.106, 0.006], [0.62, 0.086, 0.07, 0], [0.9, 0.026, 0.024, 0.004], [1, 0.018, 0.016, 0.006]],
  dorsal: [{ t0: 0.32, t1: 0.45, h: 0.15, shape: 'falcate', col: 0x5a646c }, { t0: 0.75, t1: 0.78, h: 0.025, shape: 'falcate', col: 0x5a646c }],
  anal: [{ t0: 0.76, t1: 0.79, h: 0.02, shape: 'falcate', col: 0xb8bcc0 }],
  pect: { t: 0.22, len: 0.22, col: 0x4c565e, v: -0.5 }, pelv: { t: 0.56, len: 0.05, col: 0x8a949a },
  tail: { kind: 'lunate', len: 0.22, span: 0.24, col: 0x5a646c }, eye: { t: 0.06, v: 0.28, r: 0.014, iris: 0x0c0d10 },
  teeth: { n: 12, len: 0.024, col: 0xf6f4ee, t: 0.05, y: -0.03 },
  paint: (t, v) => {
    if (v < -0.12 + 0.1 * Math.sin(t * 28 + 1)) return 0xf4f4f0;
    if (t > 0.13 && t < 0.2 && v > -0.4 && v < 0.3 && ((t * 70) % 1) < 0.25) return 0x3a4248; // 鰓裂
    if (t > 0.2 && t < 0.25 && v < -0.05 && v > -0.4) return 0x1c2024; // 胸鰭基部黑斑
    return shade(0x5e6870, 0x9aa2a8, -0.05, 0.3)(v);
  },
};
// 鋸鰩（尖齒鋸鰩）：扁平的前半身、往前伸出一支長長的扁鋸，兩側一排齒；兩個高背鰭、鯊魚尾；背面黃褐灰、腹面白
S.nokogiriei = {
  tailLen: 0.18, prof: [[0, 0.01, 0.024, 0], [0.08, 0.026, 0.06, 0], [0.22, 0.046, 0.12, 0.004], [0.34, 0.056, 0.11, 0.006], [0.42, 0.056, 0.06, 0.008], [0.68, 0.045, 0.036, 0.008], [0.9, 0.022, 0.018, 0.006], [1, 0.016, 0.013, 0.008]],
  dorsal: [{ t0: 0.4, t1: 0.5, h: 0.12, shape: 'falcate', col: 0x9a8e6a }, { t0: 0.68, t1: 0.76, h: 0.1, shape: 'falcate', col: 0x9a8e6a }],
  anal: [],
  pect: { t: 0.3, len: 0, col: 0x9a8e6a }, pelv: { t: 0.45, len: 0.08, col: 0xa89c78 },
  tail: { kind: 'shark', len: 0.18, span: 0.12, col: 0x9a8e6a }, eye: { t: 0.12, v: 0.88, r: 0.012, iris: 0x4a4030 },
  rostrum: { len: 0.36, w0: 0.024, w1: 0.016, th: 0.006, col: 0xa89c78, under: 0xe8e2d4, y: 0, teeth: 22, tooth: 0xf2eee2 },
  paint: (t, v) => { if (v < -0.1) return 0xf2eee4; return shade(0xa0946e, 0xc0b490, 0.2, 0.5)(v); },
};
// 腔棘魚（西印度洋矮腔棘魚）：活化石；粗壯身體、鋼藍色帶不規則白斑；胸鰭、腹鰭、第二背鰭、臀鰭都長在肉柄上；扇形第一背鰭；三葉尾（中間多一小葉）；眼睛會反綠光
S.sirakansu = {
  tailLen: 0.18, prof: [[0, 0.03, 0.026, -0.01], [0.08, 0.1, 0.07, 0], [0.32, 0.145, 0.086, 0.01], [0.62, 0.12, 0.066, 0], [0.86, 0.07, 0.036, 0], [1, 0.04, 0.02, 0]],
  dorsal: [{ t0: 0.3, t1: 0.4, h: 0.12, shape: 'spiny', col: 0x34446a }], anal: [],
  pect: { t: 0.25, len: 0, col: 0x34446a },
  tail: { kind: 'triple', len: 0.18, span: 0.15, col: 0x34446a }, eye: { t: 0.07, v: 0.35, r: 0.022, iris: 0x9ad040 },
  lobes: [
    { t: 0.26, v: -0.45, len: 0.2, col: 0x34446a, flesh: 0x3c4c74, paired: true },
    { t: 0.52, v: -0.85, len: 0.16, col: 0x34446a, flesh: 0x3c4c74, paired: true },
    { t: 0.64, v: 1, len: 0.16, col: 0x34446a, flesh: 0x3c4c74, paired: false },
    { t: 0.67, v: -1, len: 0.16, col: 0x34446a, flesh: 0x3c4c74, paired: false },
  ],
  paint: (t, v, r) => {
    let c = shade(0x2c3a62, 0x46557a, -0.3, 0.5)(v);
    if (t > 0.06 && r < 0.2) c = mix(c, 0xdce0ea, 0.85);
    else if (t > 0.06 && r < 0.3) c = mix(c, 0xdce0ea, 0.4);
    return c;
  },
};
// 六鰓鯊（灰六鰓鯊）：粗大、鈍圓的吻；只有一個背鰭，長在很後面；尾鰭上葉很長；灰褐色、肚子淡；六條鰓裂；綠色的眼睛
S.kagurazame = {
  tailLen: 0.3, prof: [[0, 0.035, 0.045, -0.006], [0.06, 0.07, 0.08, 0], [0.3, 0.1, 0.09, 0.008], [0.6, 0.08, 0.065, 0], [0.88, 0.03, 0.025, 0], [1, 0.018, 0.016, 0.006]],
  dorsal: [{ t0: 0.62, t1: 0.7, h: 0.06, shape: 'falcate', col: 0x5e5850 }], anal: [{ t0: 0.66, t1: 0.73, h: 0.03, shape: 'falcate', col: 0x8a847a }],
  pect: { t: 0.22, len: 0.15, col: 0x5e5850, v: -0.6 }, pelv: { t: 0.55, len: 0.06, col: 0x8a847a },
  tail: { kind: 'shark', len: 0.3, span: 0.15, col: 0x5e5850 }, eye: { t: 0.06, v: 0.3, r: 0.02, iris: 0x3ac88a },
  paint: (t, v) => {
    if (t > 0.11 && t < 0.2 && v > -0.5 && v < 0.35 && ((t * 66) % 1) < 0.22) return 0x2e2a26; // 六條鰓裂
    if (v < -0.3) return 0xc0b8aa;
    let c = shade(0x645e54, 0x968e80, -0.1, 0.3)(v);
    if (Math.abs(v - 0.05) < 0.04 && t > 0.2) c = mix(c, 0xb8b0a0, 0.4);
    return c;
  },
};
// 哥布林鯊（歐氏尖吻鮫）：頭上一支扁長的刀形吻；吻下面能往前彈出的顎、一排釘子般的細牙；鬆軟的粉灰色身體；兩個小小的圓背鰭；尾鰭上葉長、幾乎沒有下葉
S.mitsukurizame = {
  tailLen: 0.3, prof: [[0, 0.032, 0.03, -0.012], [0.08, 0.072, 0.064, -0.006], [0.3, 0.094, 0.074, 0.004], [0.6, 0.075, 0.056, 0], [0.86, 0.034, 0.028, 0.004], [1, 0.02, 0.016, 0.008]],
  dorsal: [{ t0: 0.42, t1: 0.5, h: 0.05, shape: 'soft', col: 0x9a8a8e }, { t0: 0.6, t1: 0.67, h: 0.045, shape: 'soft', col: 0x9a8a8e }],
  anal: [{ t0: 0.6, t1: 0.7, h: 0.045, shape: 'soft', col: 0xb09ea0 }],
  pect: { t: 0.22, len: 0.1, col: 0x9a8a8e, v: -0.6 }, pelv: { t: 0.5, len: 0.06, col: 0xb09ea0 },
  tail: { kind: 'thresher', len: 0.3, span: 0.1, col: 0x9a8a8e }, eye: { t: 0.09, v: 0.35, r: 0.012, iris: 0x2a2428 },
  rostrum: { len: 0.15, w0: 0.05, w1: 0.018, th: 0.012, col: 0xb8a4a6, under: 0xd8c8c8, y: 0.3 },
  teeth: { n: 14, len: 0.03, col: 0xf4f0ea, t: 0.02, y: -0.024 },
  paint: (t, v) => {
    if (t < 0.06 && v < -0.2) return 0xc87a80; // 彈出的顎
    if (t > 0.13 && t < 0.2 && v > -0.4 && v < 0.2 && ((t * 70) % 1) < 0.2) return 0x6a5a5e;
    return shade(0x9a8a8e, 0xd2c2c2, -0.2, 0.5)(v);
  },
};

export const fishModelIds = () => Object.keys(S);

// ---------- 產生幾何 ----------
function prof(p: Prof, t: number) {
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    if (t <= b[0] || i === p.length - 2) {
      const k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1)));
      const e = k * k * (3 - 2 * k);
      return { h: a[1] + (b[1] - a[1]) * e, w: a[2] + (b[2] - a[2]) * e, y: (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * e };
    }
  }
  return { h: 0, w: 0, y: 0 };
}

class Tris {
  pos: number[] = []; col: number[] = [];
  private c = new THREE.Color();
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, hex: number) {
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.c.setHex(hex);
    // 頂點色要線性（材質會轉回 sRGB）
    const r = this.c.r, g = this.c.g, b = this.c.b;
    for (let i = 0; i < 3; i++) this.col.push(r, g, b);
  }
  quad(a: number[], b: number[], c: number[], d: number[], hex: number) { this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], hex); this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], hex); }
}

/** 身體段數（沿身長 × 一圈）：夠看出斑點、又不會太多面 */
export const FISH_SEG = { along: 30, around: 20 };

/** 產生一條魚的幾何（頂點色、平面著色用）；不認得的 id 回 null */
export function buildFishGeometry(id: string): THREE.BufferGeometry | null {
  const s = S[id]; if (!s) return null;
  const T = new Tris();
  const Lb = 1 - s.tailLen;
  const X = (t: number) => 0.5 - t * Lb;
  const N = FISH_SEG.along, M = FISH_SEG.around;
  // 身體：一圈一圈
  const ring = (t: number) => {
    const p = prof(s.prof, t); const out: number[][] = [];
    for (let j = 0; j < M; j++) { const a = (j / M) * Math.PI * 2; out.push([X(t), p.y + p.h * Math.sin(a), p.w * Math.cos(a)]); }
    return out;
  };
  const tAt = (i: number) => Math.pow(i / N, 1.08);
  let prev = ring(0);
  for (let i = 1; i <= N; i++) {
    const t0 = tAt(i - 1), t1 = tAt(i), cur = ring(t1);
    for (let j = 0; j < M; j++) {
      const j2 = (j + 1) % M;
      const vm = Math.sin(((j + 0.5) / M) * Math.PI * 2);
      const col = s.paint((t0 + t1) / 2, vm, hash(i, j));
      T.quad(prev[j], cur[j], cur[j2], prev[j2], col);
    }
    prev = cur;
  }
  // 嘴尖、尾柄封口
  { const p0 = prof(s.prof, 0), r0 = ring(0); const tip = [X(0) + 0.012, p0.y, 0]; for (let j = 0; j < M; j++) { const j2 = (j + 1) % M; T.tri(tip[0], tip[1], tip[2], r0[j2][0], r0[j2][1], r0[j2][2], r0[j][0], r0[j][1], r0[j][2], s.paint(0, Math.sin(((j + 0.5) / M) * Math.PI * 2), 0)); } }
  { const p1 = prof(s.prof, 1), r1 = prev; const c = [X(1) - 0.004, p1.y, 0]; for (let j = 0; j < M; j++) { const j2 = (j + 1) % M; T.tri(c[0], c[1], c[2], r1[j][0], r1[j][1], r1[j][2], r1[j2][0], r1[j2][1], r1[j2][2], s.paint(1, 0, 0)); } }
  // 稜鱗：側線後段一排凸起的硬鱗（薄長條，左右各一）
  if (s.scutes) for (const sd of [-1, 1]) {
    const K = 10;
    for (let k = 0; k < K; k++) {
      const ta = 0.5 + 0.48 * k / K, tb = 0.5 + 0.48 * (k + 0.8) / K;
      const pa = prof(s.prof, ta), pb = prof(s.prof, tb);
      const ya = pa.y + pa.h * 0.05, yb = pb.y + pb.h * 0.05;
      T.quad([X(ta), ya + 0.008, sd * (pa.w + 0.003)], [X(tb), yb + 0.008, sd * (pb.w + 0.003)], [X(tb), yb - 0.008, sd * (pb.w + 0.003)], [X(ta), ya - 0.008, sd * (pa.w + 0.003)], s.scutes);
    }
  }
  // 背鰭／臀鰭：沿基部的條帶
  const finStrip = (f: Fin, up: number) => {
    const K = 10;
    const top = (u: number) => {
      switch (f.shape) {
        case 'spiny': return 0.75 + 0.25 * Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) - 0.2 * ss(0.55, 0.7, u) * (1 - ss(0.7, 0.95, u)) - 0.6 * ss(0.85, 1, u);
        case 'soft': return Math.sin(Math.min(1, u * 1.3 + 0.2) * Math.PI * 0.75) * (1 - 0.7 * ss(0.8, 1, u));
        case 'falcate': return (1 - u) * (1 - u) * 1.1 + 0.15 * (1 - u);
        case 'sail': return 0.35 + 0.65 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5) - 0.45 * ss(0.3, 0.85, u) - 0.45 * ss(0.85, 1, u);
        case 'low': return 0.85 - 0.3 * u;
        case 'ribbon': return 1;
      }
    };
    for (let k = 0; k < K; k++) {
      const ua = k / K, ub = (k + 1) / K;
      const ta = f.t0 + (f.t1 - f.t0) * ua, tb = f.t0 + (f.t1 - f.t0) * ub;
      const pa = prof(s.prof, ta), pb = prof(s.prof, tb);
      const ba = pa.y + up * pa.h * 0.94, bb = pb.y + up * pb.h * 0.94;
      const ha = Math.max(0.002, f.h * top(ua)), hb = Math.max(0.002, f.h * top(ub));
      // 帆往後倒一點
      const lean = f.shape === 'falcate' ? 0.35 : f.shape === 'sail' ? 0.12 : 0.15;
      const col = f.spots && hash(k, up * 7 + Math.round(f.t0 * 100)) > 0.55 ? f.spots : f.col;
      T.quad([X(ta), ba, 0], [X(tb), bb, 0], [X(tb) - hb * lean, bb + up * hb, 0], [X(ta) - ha * lean, ba + up * ha, 0], col);
    }
  };
  for (const f of s.dorsal) finStrip(f, 1);
  // 頭足類側鰭：水平的薄片，左右各一（邊緣波浪）
  if (s.sideFin) {
    const sf = s.sideFin, K = 14;
    for (const sd of [-1, 1]) for (let k = 0; k < K; k++) {
      const ua = k / K, ub = (k + 1) / K;
      const ta = sf.t0 + (sf.t1 - sf.t0) * ua, tb = sf.t0 + (sf.t1 - sf.t0) * ub;
      const pa = prof(s.prof, ta), pb = prof(s.prof, tb);
      const wf = (u: number) => sf.rhomb != null ? sf.w * (u < sf.rhomb ? u / sf.rhomb : (1 - u) / (1 - sf.rhomb))
        : sf.oval ? sf.w * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.04)), 0.7) : sf.w * Math.min(1, u * 8, (1 - u) * 8);
      const ruf = (u: number) => Math.sin(u * Math.PI * (sf.ruffle ?? 0)) * 0.008;
      const za = sd * pa.w * 0.9, zb = sd * pb.w * 0.9;
      const col = sf.edge && k % 2 === 1 ? sf.edge : sf.col;
      T.quad([X(ta), pa.y, za], [X(tb), pb.y, zb], [X(tb), pb.y + ruf(ub), zb + sd * wf(ub)], [X(ta), pa.y + ruf(ua), za + sd * wf(ua)], col);
    }
  }
  // 頭足類的腕＋觸腕：從身體尾端（頭）往 -x 拖，三角形斷面的細長條
  if (s.arms) {
    const A = s.arms, pe = prof(s.prof, 1), x0 = X(1) + 0.01, S = A.seg ?? 5, SP = A.spread ?? 0;
    const arm = (a: number, L: number, th: number, club: boolean, seed: number) => {
      const r0 = Math.min(pe.h, pe.w) * 0.75;
      let prevR: number[][] | null = null;
      for (let i = 0; i <= S; i++) {
        const u = i / S;
        // 章魚：腕往四周散開，尾端往外捲
        const rr = r0 * (1 - 0.55 * u) + SP * u * u * (1 + 0.3 * Math.sin(u * 4 + seed));
        const cx = x0 - L * u * (1 - 0.35 * SP * u), cy = pe.y + rr * Math.sin(a) + Math.sin(u * 3 + seed) * 0.012 * u, cz = rr * Math.cos(a) + Math.cos(u * 2.5 + seed) * 0.01 * u;
        const w = club && u > 0.7 ? th * 1.5 : th * (1 - 0.8 * u) + 0.0015;
        const ring = [0, 1, 2].map(j => { const b = (j / 3) * Math.PI * 2 + a; return [cx, cy + w * Math.sin(b), cz + w * Math.cos(b)]; });
        if (prevR) for (let j = 0; j < 3; j++) { const j2 = (j + 1) % 3; T.quad(prevR[j], ring[j], ring[j2], prevR[j2], u > 0.75 ? A.tip : A.col); }
        prevR = ring;
      }
      if (prevR) { const e = [x0 - L - 0.008, prevR[0][1], prevR[0][2]]; for (let j = 0; j < 3; j++) { const j2 = (j + 1) % 3; T.tri(prevR[j][0], prevR[j][1], prevR[j][2], prevR[j2][0], prevR[j2][1], prevR[j2][2], e[0], e[1], e[2], A.tip); } }
    };
    for (let k = 0; k < A.n; k++) arm((k / A.n) * Math.PI * 2 + 0.2, A.len * (0.85 + 0.15 * hash(k, 3)), A.th, false, k);
    if (A.tent > 0) { arm(-0.5, A.tent, A.th * 0.6, true, 11); arm(Math.PI + 0.5, A.tent, A.th * 0.6, true, 13); }
  }

  // 外露的牙：從吻端往 +x 斜出的小三角錐（上下兩排）
  if (s.teeth) {
    const K = s.teeth, p0 = prof(s.prof, K.t ?? 0.02), p = { ...p0, y: p0.y + (K.y ?? 0) }, x = X(K.t ?? 0.012);
    const half = Math.ceil(K.n / 2);
    for (let k = 0; k < K.n; k++) {
      const upper = k < half, i = k % half;
      const z = (i - (half - 1) / 2) * Math.max(0.01, p.w * 0.55 / Math.max(1, half - 1));
      const y = p.y + (upper ? p.h * 0.08 : -p.h * 0.22);
      const tip = [x + K.len, y + (upper ? -0.008 : 0.008), z];
      const r = Math.max(0.0035, K.len * 0.18);
      const B = [[x, y, z - r], [x, y, z + r], [x, y + (upper ? r : -r), z]];
      for (let m = 0; m < 3; m++) {
        const b0 = B[m], b1 = B[(m + 1) % 3];
        T.tri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], tip[0], tip[1], tip[2], K.col);
      }
    }
  }

  // 雙髻鯊的槌頭：頭前面一片往左右伸出去的扁平板，眼睛在兩端
  if (s.hammer) {
    const H = s.hammer, p = prof(s.prof, 0.02), y = p.y, th = 0.018, K = 8;
    const xf = X(0) + 0.012, xb = X(H.len);
    const edge = (u: number) => { const z = (u * 2 - 1) * H.span; const q = Math.abs(u * 2 - 1); return { z, f: xf - 0.018 * q * q, b: xb + (xf - xb) * 0.45 * Math.pow(q, 3), t: th * (1 - 0.45 * q) }; };
    for (let k = 0; k < K; k++) {
      const a = edge(k / K), b = edge((k + 1) / K);
      T.quad([a.f, y + a.t, a.z], [b.f, y + b.t, b.z], [b.b, y + b.t, b.z], [a.b, y + a.t, a.z], H.col);
      T.quad([a.f, y - a.t, a.z], [a.b, y - a.t, a.z], [b.b, y - b.t, b.z], [b.f, y - b.t, b.z], H.under);
      T.quad([a.f, y + a.t, a.z], [a.f, y - a.t, a.z], [b.f, y - b.t, b.z], [b.f, y + b.t, b.z], H.col);
      T.quad([a.b, y + a.t, a.z], [b.b, y + b.t, b.z], [b.b, y - b.t, b.z], [a.b, y - a.t, a.z], H.col);
    }
    for (const sd of [-1, 1]) {
      const e = edge(sd < 0 ? 0 : 1), ex = (e.f + e.b) / 2, ez = sd * (H.span + 0.004), r = 0.015;
      T.quad([e.f, y + e.t, sd * H.span], [e.f, y - e.t, sd * H.span], [e.b, y - e.t, sd * H.span], [e.b, y + e.t, sd * H.span], H.col);
      const P = [[ex + r, y, ez], [ex - r, y, ez], [ex, y + r, ez], [ex, y - r, ez], [ex, y, ez + sd * r], [ex, y, ez - sd * r * 0.3]];
      const F = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
      for (const f of F) { const a = P[f[0]], b = P[f[1]], c = P[f[2]]; T.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], 0x0c0d10); }
    }
  }
  // 河豚的刺：沿身體表面法線長出的小三角錐
  if (s.spikes) {
    const K = s.spikes;
    for (let k = 0; k < K.n; k++) {
      const t = K.t0 + (K.t1 - K.t0) * hash(k, 1, 5), a = hash(k, 2, 5) * Math.PI * 2, p = prof(s.prof, t);
      const P = [X(t), p.y + p.h * Math.sin(a), p.w * Math.cos(a)];
      let ny = Math.sin(a) / Math.max(1e-3, p.h), nz = Math.cos(a) / Math.max(1e-3, p.w); const nl = Math.hypot(ny, nz) || 1; ny /= nl; nz /= nl;
      const tip = [P[0], P[1] + ny * K.len, P[2] + nz * K.len], r = K.len * 0.3;
      // 底面三點：沿 x 跟（法線×x）
      const B = [0, 1, 2].map(m => { const th = (m / 3) * Math.PI * 2; return [P[0] + Math.cos(th) * r, P[1] - nz * Math.sin(th) * r, P[2] + ny * Math.sin(th) * r]; });
      for (let m = 0; m < 3; m++) { const b0 = B[m], b1 = B[(m + 1) % 3]; T.tri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], tip[0], tip[1], tip[2], K.col); }
    }
  }
  // 大王具足蟲的腳：身體底下左右各 n 隻往外下方撐的細三角
  if (s.legs) {
    const L = s.legs;
    for (let k = 0; k < L.n; k++) {
      const t = 0.12 + 0.72 * (k + 0.5) / L.n, p = prof(s.prof, t), x = X(t), y = p.y - p.h * 0.6;
      for (const sd of [-1, 1]) {
        const z = sd * p.w * 0.6;
        T.tri(x + 0.008, y, z, x - 0.008, y, z, x - 0.004, y - L.len * 0.7, z + sd * L.len * 0.8, L.col);
        T.tri(x - 0.008, y, z, x + 0.008, y, z, x - 0.004, y - L.len * 0.7, z + sd * L.len * 0.8, L.col);
      }
    }
  }
  // 鬼蝠魟的頭鰭：頭前面左右兩片往前伸
  if (s.horns) {
    const H = s.horns, p = prof(s.prof, 0.04), x = X(0.04), y = p.y;
    for (const sd of [-1, 1]) {
      const zi = sd * p.w * 0.45, zo = sd * p.w * 0.8;
      T.quad([x, y + 0.012, zi], [x + H.len, y + 0.004, zi * 0.9], [x + H.len * 0.9, y - 0.014, zo * 0.85], [x, y - 0.016, zo], H.col);
      T.quad([x, y + 0.012, zi], [x, y - 0.016, zo], [x + H.len * 0.9, y - 0.014, zo * 0.85], [x + H.len, y + 0.004, zi * 0.9], 0xe8ecef);
    }
  }
  for (const f of s.anal) finStrip(f, -1);
  // 離鰭（鮪魚類）：背／腹後段一排小三角
  if (s.finlets) {
    const n = s.finlets.n;
    for (let k = 0; k < n; k++) {
      const t = 0.68 + 0.3 * (k + 0.5) / n; const p = prof(s.prof, t); const sz = 0.018 * (1 - k / (n * 1.6));
      for (const up of [1, -1]) { const by = p.y + up * p.h * 0.92; T.tri(X(t) + sz * 0.5, by, 0, X(t) - sz * 0.6, by, 0, X(t) - sz * 0.9, by + up * sz * 1.2, 0, s.finlets.col); }
    }
  }
  // 胸鰭／腹鰭：身體兩側斜往後
  const paired = (t: number, len: number, col: number, vv: number, spread: number) => {
    const p = prof(s.prof, t);
    for (const sd of [-1, 1]) {
      const x = X(t), y = p.y + p.h * vv, z = sd * p.w * Math.cos(Math.asin(Math.max(-1, Math.min(1, vv))));
      T.tri(x, y + 0.018, z, x, y - 0.018, z, x - len, y - len * 0.25, z + sd * len * spread, col);
      T.tri(x, y - 0.018, z, x - len * 0.8, y - len * 0.45, z + sd * len * spread * 0.8, x - len, y - len * 0.25, z + sd * len * spread, col);
    }
  };
  if (s.pect.len > 0) paired(s.pect.t, s.pect.len, s.pect.col, s.pect.v ?? -0.25, 0.35);
  if (s.pelv) paired(s.pelv.t, s.pelv.len, s.pelv.col, -0.85, 0.25);
  // 尾鰭
  if (s.tail.kind !== 'none') {
    const pe0 = prof(s.prof, 1), flat = !!s.tail.flat;
    // 平躺的魚：尾鰭畫在水平面（用身體寬度當基部）
    const pe = flat ? { ...pe0, h: pe0.w } : pe0;
    const x0 = X(1), y0 = pe.y, L = s.tail.len, H = s.tail.span;
    let pts: number[][];
    switch (s.tail.kind) {
      case 'fork': { const lo = s.tail.lowerLobe ?? 1; pts = [[x0, y0 + pe.h], [x0 - L * 0.55, y0 + H * 0.6], [x0 - L, y0 + H], [x0 - L * 0.62, y0 + H * 0.15], [x0 - L * 0.45, y0], [x0 - L * 0.62, y0 - H * 0.15], [x0 - L * lo, y0 - H * lo], [x0 - L * 0.55 * lo, y0 - H * 0.6 * lo], [x0, y0 - pe.h]]; break; }
      // 腔棘魚：上下兩葉對稱，中間再多伸出一小葉
      case 'triple': pts = [[x0, y0 + pe.h], [x0 - L * 0.45, y0 + H], [x0 - L * 0.6, y0 + H * 0.75], [x0 - L * 0.62, y0 + H * 0.12], [x0 - L, y0 + H * 0.1], [x0 - L, y0 - H * 0.1], [x0 - L * 0.62, y0 - H * 0.12], [x0 - L * 0.6, y0 - H * 0.75], [x0 - L * 0.45, y0 - H], [x0, y0 - pe.h]]; break;
      case 'lunate': pts = [[x0, y0 + pe.h], [x0 - L * 0.5, y0 + H * 0.45], [x0 - L * 0.95, y0 + H], [x0 - L * 0.55, y0 + H * 0.25], [x0 - L * 0.42, y0], [x0 - L * 0.55, y0 - H * 0.25], [x0 - L * 0.95, y0 - H], [x0 - L * 0.5, y0 - H * 0.45], [x0, y0 - pe.h]]; break;
      case 'round': pts = [[x0, y0 + pe.h], [x0 - L * 0.5, y0 + H * 0.85], [x0 - L * 0.85, y0 + H * 0.6], [x0 - L, y0 + H * 0.2], [x0 - L, y0 - H * 0.2], [x0 - L * 0.85, y0 - H * 0.6], [x0 - L * 0.5, y0 - H * 0.85], [x0, y0 - pe.h]]; break;
      // 鯊魚歪尾：上葉又長又高，下葉短
      case 'shark': pts = [[x0, y0 + pe.h], [x0 - L * 0.55, y0 + H * 0.55], [x0 - L, y0 + H], [x0 - L * 0.84, y0 + H * 0.78], [x0 - L * 0.45, y0 + H * 0.14], [x0 - L * 0.5, y0 - H * 0.12], [x0 - L * 0.36, y0 - H * 0.45], [x0 - L * 0.12, y0 - H * 0.2], [x0, y0 - pe.h]]; break;
      // 翻車魚的舵鰭：整個後緣一圈波浪
      // 長尾鯊：尾鰭上葉跟身體差不多長，細細的往後上方延伸；下葉很小
      case 'thresher': pts = [[x0, y0 + pe.h], [x0 - L * 0.5, y0 + H * 0.45], [x0 - L, y0 + H], [x0 - L * 0.96, y0 + H * 0.86], [x0 - L * 0.45, y0 + H * 0.2], [x0 - L * 0.2, y0 - H * 0.04], [x0 - L * 0.14, y0 - H * 0.3], [x0 - L * 0.05, y0 - H * 0.12], [x0, y0 - pe.h]]; break;
      case 'clavus': { pts = [[x0, y0 + pe.h]]; const n = 9; for (let k = 0; k <= n; k++) pts.push([x0 - L * (k % 2 ? 1 : 0.72), y0 + Math.max(H, pe.h * 0.95) * (1 - (2 * k) / n)]); pts.push([x0, y0 - pe.h]); break; }
      default: pts = [[x0, y0 + pe.h], [x0 - L * 0.6, y0 + H * 0.8], [x0 - L, y0 + H], [x0 - L * 0.93, y0], [x0 - L, y0 - H], [x0 - L * 0.6, y0 - H * 0.8], [x0, y0 - pe.h]];
    }
    const cx = x0 + 0.01, cy = y0;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const outer = Math.min(Math.abs(a[0] - x0), Math.abs(b[0] - x0)) > L * 0.75;
      const tc = s.tail.edge && outer ? s.tail.edge : s.tail.col;
      if (flat) T.tri(cx, cy, 0, a[0], y0, a[1] - y0, b[0], y0, b[1] - y0, tc);
      else T.tri(cx, cy, 0, a[0], a[1], 0, b[0], b[1], 0, tc);
    }
  }
  // 尖嘴（旗魚）
  if (s.bill) {
    const p = prof(s.prof, 0.02); const x = X(0.02), y = p.y + 0.004, b = s.billW ?? 0.008, L = s.bill;
    const tip = [x + L, y - 0.004, 0];
    const q = [[x, y + b, 0], [x, y, b], [x, y - b, 0], [x, y, -b]];
    for (let k = 0; k < 4; k++) { const a = q[k], c = q[(k + 1) % 4]; T.tri(tip[0], tip[1], tip[2], a[0], a[1], a[2], c[0], c[1], c[2], 0x1a2440); }
  }
  // 扇形大鰭（飛魚）：一把扇子，鰭條深淺交錯
  if (s.fans) for (const F of s.fans) {
    const p = prof(s.prof, F.t), x = X(F.t), y = p.y + p.h * F.v, K = 8;
    const zc = p.w * Math.cos(Math.asin(Math.max(-1, Math.min(1, F.v))));
    for (const sd of [-1, 1]) {
      const o = [x, y, sd * zc];
      const ol = Math.hypot(1, F.tilt);
      const ray = (u: number) => {
        const a = F.open[0] + (F.open[1] - F.open[0]) * u, L = F.len * (0.62 + 0.38 * Math.sin(Math.PI * (0.25 + 0.75 * u)));
        return [x - Math.cos(a) * L, y + Math.sin(a) * L * F.tilt / ol, sd * (zc + Math.sin(a) * L / ol)];
      };
      for (let k = 0; k < K; k++) { const a = ray(k / K), b = ray((k + 1) / K); T.tri(o[0], o[1], o[2], a[0], a[1], a[2], b[0], b[1], b[2], k % 2 ? F.ray : F.col); }
    }
  }
  // 鸚哥魚的鳥喙：上下兩片齒板，中間留一條縫
  if (s.beak) {
    const p = prof(s.prof, 0.04), xf = X(0) + 0.034, xb = X(0.06), y = prof(s.prof, 0).y, w = p.w * 1.05;
    const plate = (up: number) => {
      const F = [xf, y + up * 0.004, 0], U = [xb, y + up * p.h * 0.85, 0], L = [xb, y + up * 0.004, -w], R = [xb, y + up * 0.004, w];
      T.tri(F[0], F[1], F[2], U[0], U[1], U[2], L[0], L[1], L[2], s.beak!); T.tri(F[0], F[1], F[2], R[0], R[1], R[2], U[0], U[1], U[2], s.beak!);
      T.tri(F[0], F[1], F[2], L[0], L[1], L[2], R[0], R[1], R[2], mix(s.beak!, 0xffffff, 0.35));
    };
    plate(1); plate(-1);
  }
  // 肉質柄鰭（腔棘魚）：一段三角斷面的肉柄，末端接一片菱形槳鰭
  if (s.lobes) for (const L of s.lobes) {
    const p = prof(s.prof, L.t);
    for (const sd of L.paired ? [-1, 1] : [0]) {
      const zc = sd ? sd * p.w * Math.cos(Math.asin(Math.max(-1, Math.min(1, L.v)))) * 0.9 : 0;
      const o = [X(L.t), p.y + p.h * L.v * (sd ? 1 : 0.92), zc];
      let d = [-1, L.v > 0 ? 0.55 : -0.55, sd * 0.45]; const dl = Math.hypot(d[0], d[1], d[2]); d = d.map(c => c / dl);
      const e = [o[0] + d[0] * L.len * 0.42, o[1] + d[1] * L.len * 0.42, o[2] + d[2] * L.len * 0.42];
      // 肉柄：三角斷面，根粗尾細
      const nrm = [-d[1], d[0], 0], bz = [0, 0, 1];
      const ringAt = (c: number[], r: number) => [0, 1, 2].map(j => { const a = (j / 3) * Math.PI * 2; return [c[0] + (nrm[0] * Math.cos(a)) * r, c[1] + (nrm[1] * Math.cos(a)) * r, c[2] + bz[2] * Math.sin(a) * r]; });
      const r0 = ringAt(o, 0.022), r1 = ringAt(e, 0.012);
      for (let j = 0; j < 3; j++) { const j2 = (j + 1) % 3; T.quad(r0[j], r1[j], r1[j2], r0[j2], L.flesh); }
      // 槳鰭：在肉柄跟 y 軸構成的平面上
      const tip = [e[0] + d[0] * L.len * 0.58, e[1] + d[1] * L.len * 0.58, e[2] + d[2] * L.len * 0.58];
      const mid = [e[0] + d[0] * L.len * 0.22, e[1] + d[1] * L.len * 0.22, e[2] + d[2] * L.len * 0.22], wd = L.len * 0.2;
      const a = [mid[0] + nrm[0] * wd, mid[1] + nrm[1] * wd, mid[2]], b = [mid[0] - nrm[0] * wd, mid[1] - nrm[1] * wd, mid[2]];
      T.tri(e[0], e[1], e[2], a[0], a[1], a[2], tip[0], tip[1], tip[2], L.col); T.tri(e[0], e[1], e[2], tip[0], tip[1], tip[2], b[0], b[1], b[2], L.col);
    }
  }
  // 往前伸的扁平吻（鋸鰩的鋸子、哥布林鯊的刀形吻）：上下兩面＋兩側邊，鋸鰩兩邊再長一排齒
  if (s.rostrum) {
    const R = s.rostrum, p = prof(s.prof, 0.03), K = 6;
    const x0 = X(0.03), y0 = p.y + p.h * R.y;
    const at = (u: number) => ({ x: x0 + R.len * u, y: y0 - R.th * 1.5 * u * u, w: R.w0 + (R.w1 - R.w0) * u, h: R.th * (1 - 0.5 * u) });
    for (let k = 0; k < K; k++) {
      const a = at(k / K), b = at((k + 1) / K);
      T.quad([a.x, a.y + a.h, -a.w], [b.x, b.y + b.h, -b.w], [b.x, b.y + b.h, b.w], [a.x, a.y + a.h, a.w], R.col);
      T.quad([a.x, a.y - a.h, a.w], [b.x, b.y - b.h, b.w], [b.x, b.y - b.h, -b.w], [a.x, a.y - a.h, -a.w], R.under);
      for (const sd of [-1, 1]) T.quad([a.x, a.y + a.h, sd * a.w], [b.x, b.y + b.h, sd * b.w], [b.x, b.y - b.h, sd * b.w], [a.x, a.y - a.h, sd * a.w], R.col);
    }
    { const e = at(1); T.quad([e.x, e.y + e.h, -e.w], [e.x, e.y + e.h, e.w], [e.x, e.y - e.h, e.w], [e.x, e.y - e.h, -e.w], R.col); }
    if (R.teeth) for (let k = 0; k < R.teeth; k++) {
      const u = 0.08 + 0.9 * (k + 0.5) / R.teeth, c = at(u), L = R.len * 0.012;
      for (const sd of [-1, 1]) {
        const tip = [c.x - L * 0.4, c.y, sd * (c.w + L * 2.4)];
        T.tri(c.x + L, c.y, sd * c.w, c.x - L, c.y + c.h, sd * c.w, tip[0], tip[1], tip[2], R.tooth ?? 0xf0ece0);
        T.tri(c.x - L, c.y - c.h, sd * c.w, c.x + L, c.y, sd * c.w, tip[0], tip[1], tip[2], R.tooth ?? 0xf0ece0);
      }
    }
  }
  // 鸚鵡螺的殼：對數螺旋的管子，每轉一圈放大 grow 倍；外側上半有紅褐色放射條紋，殼口內側深色
  if (s.shell) {
    const H = s.shell, N = 32, M = 8, b = Math.log(H.grow) / (Math.PI * 2);
    const p0 = H.end - H.turns * Math.PI * 2;
    const ringS = (phi: number) => {
      const R = H.r * Math.exp(b * (phi - H.end)), tr = R * 0.52, tz = R * H.width;
      const cx = H.x + R * Math.cos(phi), cy = H.y + R * Math.sin(phi);
      return Array.from({ length: M }, (_, j) => { const a = (j / M) * Math.PI * 2; return [cx + tr * Math.cos(a) * Math.cos(phi), cy + tr * Math.cos(a) * Math.sin(phi), tz * Math.sin(a)]; });
    };
    let prevS = ringS(p0);
    for (let i = 1; i <= N; i++) {
      const ph0 = p0 + (H.end - p0) * (i - 1) / N, ph1 = p0 + (H.end - p0) * i / N, cur = ringS(ph1);
      for (let j = 0; j < M; j++) {
        const j2 = (j + 1) % M, ca = Math.cos(((j + 0.5) / M) * Math.PI * 2), pm = (ph0 + ph1) / 2;
        const band = i % 2 === 0;
        const outerTop = ca > -0.45 && Math.sin(pm) > -0.6 && pm < H.end - 0.9;
        const col = ca < -0.6 ? mix(H.col, H.inner, 0.25) : outerTop && band ? H.stripe : H.col;
        T.quad(prevS[j], cur[j], cur[j2], prevS[j2], col);
      }
      prevS = cur;
    }
    // 殼口：深色內壁
    const R1 = H.r, c1 = [H.x + R1 * Math.cos(H.end), H.y + R1 * Math.sin(H.end), 0];
    for (let j = 0; j < M; j++) { const a = prevS[j], c = prevS[(j + 1) % M]; T.tri(c1[0], c1[1], c1[2], c[0], c[1], c[2], a[0], a[1], a[2], H.inner); }
  }
  // 眼睛：虹膜（淺色八角盤）＋黑瞳（小八面體），左右各一（雙髻鯊的眼睛畫在槌頭兩端）
  if (s.eye.r > 0) {
    const p = prof(s.prof, s.eye.t); const x = X(s.eye.t), y = p.y + p.h * s.eye.v;
    const zc = p.w * Math.cos(Math.asin(Math.max(-1, Math.min(1, s.eye.v))));
    for (const sd of [-1, 1]) {
      const z = sd * (zc + 0.002), r = s.eye.r;
      for (let k = 0; k < 8; k++) {
        const a0 = k / 8 * Math.PI * 2, a1 = (k + 1) / 8 * Math.PI * 2;
        T.tri(x, y, z, x + Math.cos(a0) * r, y + Math.sin(a0) * r, z, x + Math.cos(a1) * r, y + Math.sin(a1) * r, z, s.eye.iris);
      }
      const pr = r * 0.62, pz = z + sd * pr * 0.5;
      const P = [[x + pr, y, pz], [x - pr, y, pz], [x, y + pr, pz], [x, y - pr, pz], [x, y, pz + sd * pr * 0.6], [x, y, pz - sd * pr * 0.6]];
      const F = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
      for (const f of F) { const a = P[f[0]], b = P[f[1]], c = P[f[2]]; T.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], 0x0c0d10); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(T.col, 3));
  // 正規化：全長 1、置中
  g.computeBoundingBox();
  const bb = g.boundingBox!; const len = bb.max.x - bb.min.x || 1;
  g.translate(-(bb.max.x + bb.min.x) / 2, -(bb.max.y + bb.min.y) / 2, -(bb.max.z + bb.min.z) / 2);
  g.scale(1 / len, 1 / len, 1 / len);
  g.computeVertexNormals();
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/** 共用材質：頂點色、雙面（鰭是單片）、平面著色 */
let mat: THREE.MeshLambertMaterial | null = null;
export function fishMaterial() { return (mat ??= new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true })); }
/** 剪影（還沒釣過）：一樣外形、全暗 */
let silMat: THREE.MeshBasicMaterial | null = null;
export function fishSilMaterial() { return (silMat ??= new THREE.MeshBasicMaterial({ color: 0x55606b, side: THREE.DoubleSide })); }
/** 幾何快取（同一種魚只產生一次）；dispose 全部清掉 */
const cache = new Map<string, THREE.BufferGeometry>();
const photoMats = new Map<string, THREE.MeshBasicMaterial>();
const photoTexs = new Map<string, THREE.Texture>();

/** 照片魚的平面卡片（高＝1、寬依圖片比例，面向 +z）；給手上秀漁獲用 */
function photoFishGeometry(id: string): THREE.BufferGeometry | null {
  if (!FISH_PHOTO[id]) return null;
  let g = cache.get(id);
  if (g) return g;
  // 上傳圖 168×198
  const geo = new THREE.PlaneGeometry(168 / 198, 1);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.computeVertexNormals();
  cache.set(id, geo);
  return geo;
}

export function fishPhotoMaterial(id: string): THREE.MeshBasicMaterial | null {
  if (!FISH_PHOTO[id]) return null;
  let m = photoMats.get(id);
  if (m) return m;
  m = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  photoMats.set(id, m);
  const coarse = matchMediaCoarse();
  void loadGameTextureAsync({
    url: FISH_PHOTO[id],
    ktx2Url: FISH_PHOTO_KTX2[id] ?? null,
    coarse,
    kind: 'small',
  }).then(
    (tex) => {
      photoTexs.get(id)?.dispose();
      photoTexs.set(id, tex);
      m!.map = tex;
      m!.needsUpdate = true;
    },
    () => { m!.color.setHex(0x8899aa); m!.needsUpdate = true; },
  );
  return m;
}

/**
 * 金色異色：同一個魚模型，頂點色整組換成金色（靜態，沒有任何持續動畫）。
 * 亮度保留（原本偏亮的地方＝亮金、偏暗的眼睛／背＝深琥珀），所以輪廓、腹背層次、眼睛都還在，不會變成一坨黃。
 */
const GOLD_DARK = [0.36, 0.22, 0.02], GOLD_LIGHT = [1.0, 0.84, 0.30];
export function goldTintColors(src: ArrayLike<number>, out: Float32Array = new Float32Array(src.length)): Float32Array {
  for (let i = 0; i + 2 < src.length; i += 3) {
    // 亮度（0～1）：重一點的綠色權重；壓一下對比，讓暗色魚（黑鯛、鮪）金色也夠亮
    const l = Math.min(1, Math.max(0, Math.pow(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2], 0.7)));
    for (let c = 0; c < 3; c++) out[i + c] = GOLD_DARK[c] + (GOLD_LIGHT[c] - GOLD_DARK[c]) * l;
  }
  return out;
}
const goldCache = new Map<string, THREE.BufferGeometry>();
/** 金色版的幾何（同一種魚只做一次；照片魚沒有頂點色，走 goldPhotoMaterial） */
export function goldFishGeometry(id: string): THREE.BufferGeometry | null {
  if (isPhotoFish(id)) return null;
  let g = goldCache.get(id); if (g) return g;
  const src = fishGeometry(id) ?? (id ? fishGeometry(FISH_FALLBACK_MODEL) : null);
  if (!src) return null;
  g = src.clone();
  const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (col && col.itemSize >= 3) {
    const n = col.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = col.getX(i); a[i * 3 + 1] = col.getY(i); a[i * 3 + 2] = col.getZ(i); }
    g.setAttribute('color', new THREE.BufferAttribute(goldTintColors(a), 3));
  }
  goldCache.set(id, g);
  return g;
}
/** 照片魚的金色：同一張圖乘上金色（靜態色調） */
const goldPhotoMats = new Map<string, THREE.MeshBasicMaterial>();
export function goldPhotoMaterial(id: string): THREE.MeshBasicMaterial | null {
  const base = fishPhotoMaterial(id);
  if (!base) return null;
  let m = goldPhotoMats.get(id); if (m) return m;
  m = base.clone(); m.color.setHex(0xffd24a);
  goldPhotoMats.set(id, m);
  // 圖還沒載入完：載入後把同一張貼圖接上來
  let tries = 0;
  const sync = () => { if (base.map) { m!.map = base.map; m!.needsUpdate = true; } else if (++tries < 600) requestAnimationFrame(sync); };
  if (typeof requestAnimationFrame === 'function') sync(); else m.map = base.map;
  return m;
}

/** 秀漁獲／圖鑑以外的 3D 場景：3D 魚或照片平面；認不得的 id 回 null，不會丟例外。gold＝金色異色（金色幾何／色調，靜態） */
export function makeFishMesh(id: string, gold = false): THREE.Mesh | null {
  if (isPhotoFish(id)) {
    const geo = photoFishGeometry(id), mat = gold ? goldPhotoMaterial(id) : fishPhotoMaterial(id);
    if (!geo || !mat) return null;
    return new THREE.Mesh(geo, mat);
  }
  // 不認得的魚（伺服器比這版客戶端新）：用一般魚的樣子代替，不要整條不見
  const geo = (gold ? goldFishGeometry(id) : null) ?? fishGeometry(id) ?? (id ? fishGeometry(FISH_FALLBACK_MODEL) : null);
  if (!geo) return null;
  return new THREE.Mesh(geo, fishMaterial());
}
/** 不認得的魚種 id 秀漁獲時用的模型 */
export const FISH_FALLBACK_MODEL = 'suzuki';

export function fishGeometry(id: string) {
  if (isPhotoFish(id)) return photoFishGeometry(id);
  let g = cache.get(id); if (!g) { const n = buildFishGeometry(id); if (!n) return null; g = n; cache.set(id, g); } return g;
}
export function disposeFishGeometries() {
  for (const g of cache.values()) g.dispose();
  cache.clear();
  for (const g of goldCache.values()) g.dispose();
  goldCache.clear();
  for (const m of goldPhotoMats.values()) m.dispose();
  goldPhotoMats.clear();
  mat?.dispose(); mat = null;
  silMat?.dispose(); silMat = null;
  for (const m of photoMats.values()) m.dispose();
  photoMats.clear();
  for (const t of photoTexs.values()) t.dispose();
  photoTexs.clear();
}
