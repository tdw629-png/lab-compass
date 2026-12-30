// 저자 소속(영문) → 사이트에서 쓰는 대학 이름. 긴 표현부터 찾고, 찾은 부분은 지워 짧은 이름과 겹치지 않게 함
// 한 줄: 대학|영문 표현|영문 표현… (소문자, 띄어쓰기는 있어도 없어도 됨). 병원은 그 병원이 속한 대학으로 기존 자료와 같게 연결
const LIST = `
서울대학교|seoul national university|snu bundang hospital|boramae medical center|smg snu
서울과학기술대학교|seoul national university of science and technology|seoultech
서울교육대학교|seoul national university of education
연세대학교|yonsei university|severance hospital|yongin severance|gangnam severance
고려대학교|korea university
고려사이버대학교|cyber university of korea|korea cyber university
성균관대학교|sungkyunkwan university|samsung medical center|kangbuk samsung hospital|samsung changwon hospital|sung kyun kwan university
경희대학교|kyung hee university
부산대학교|pusan national university|busan national university
가톨릭대학교|catholic university of korea|seoul st marys hospital|bucheon st marys hospital|yeouido st marys hospital|eunpyeong st marys hospital|uijeongbu st marys hospital|incheon st marys hospital|st vincents hospital|daejeon st marys hospital
경북대학교|kyungpook national university|kyungbook national university
울산대학교|university of ulsan|ulsan college of medicine|ulsan university|asan medical center|gangneung asan hospital
울산과학대학교|ulsan college
한양대학교|hanyang university
중앙대학교|chung ang university|chungang university
가천대학교|gachon university|gil medical center
전남대학교|chonnam national university|jeonnam national university
건국대학교|konkuk university
이화여자대학교|ewha womans university|ewha womens university|ewha woman university|ewha womans
경상국립대학교|gyeongsang national university|gyeongnam national university of science and technology
강원대학교|kangwon national university
충남대학교|chungnam national university
동국대학교|dongguk university
한림대학교|hallym university
한림성심대학교|hallym polytechnic university
전북대학교|jeonbuk national university|chonbuk national university
단국대학교|dankook university
아주대학교|ajou university
순천향대학교|soonchunhyang university|soon chun hyang university
계명대학교|keimyung university
계명문화대학교|keimyung college university|keimyung college
영남대학교|yeungnam university
영남이공대학교|yeungnam university college
인제대학교|inje university|haeundae paik hospital|busan paik hospital|ilsan paik hospital|sanggye paik hospital
충북대학교|chungbuk national university
국립부경대학교|pukyong national university
인하대학교|inha university
인하공업전문대학|inha technical college
한국과학기술원|korea advanced institute of science and technology|korea advanced institute of science & technology|korea advanced institute of science technology|kaist
포항공과대학교|pohang university of science and technology|pohang university of science & technology|pohang university of science technology|postech
동아대학교|dong a university|donga university
차의과학대학교|cha university|cha bundang medical center|cha gangnam medical center|cha ilsan medical center
과학기술연합대학원대학교|university of science and technology ust|university of science & technology ust|korea university of science and technology|korea university of science & technology|korea national university of science and technology|kist school|university of science and technology daejeon|university of science and technology | daejeon|university of science and technology | ust
제주대학교|jeju national university|cheju national university
제주한라대학교|cheju halla university|jeju halla university
국민대학교|kookmin university
국립공주대학교|kongju national university|gongju national university
공주교육대학교|gongju national university of education
을지대학교|eulji university|nowon eulji
서강대학교|sogang university
조선대학교|chosun university
조선간호대학교|chosun nursing college
원광대학교|wonkwang university
원광보건대학교|wonkwang health science university
세종대학교|sejong university
대구가톨릭대학교|daegu catholic university|catholic university of daegu
부산가톨릭대학교|catholic university of pusan|catholic university of busan
가톨릭관동대학교|catholic kwandong university|international st marys hospital
건양대학교|konyang university
경기대학교|kyonggi university
국립순천대학교|sunchon national university|suncheon national university
국립군산대학교|kunsan national university
광운대학교|kwangwoon university
국립창원대학교|changwon national university
동의대학교|dong eui university
동의과학대학교|dong eui institute of technology
광주과학기술원|gwangju institute of science and technology|gwangju institute of science & technology|gist gwangju
숭실대학교|soongsil university
울산과학기술원|ulsan national institute of science and technology|ulsan national institute of science & technology|unist
대구경북과학기술원|daegu gyeongbuk institute of science and technology|daegu gyeongbuk institute of science & technology|daegu gyeongbuk institute of science technology|dgist
대구대학교|daegu university
상명대학교|sangmyung university
국립목포대학교|mokpo national university
고신대학교|kosin university
명지대학교|myongji university
동신대학교|dongshin university
국립한국교통대학교|korea national university of transportation
국립한밭대학교|hanbat national university
대전대학교|daejeon university
국립한국해양대학교|korea maritime and ocean university|korea maritime & ocean university|korea maritime ocean university
경성대학교|kyungsung university
국립금오공과대학교|kumoh national institute of technology
삼육대학교|sahmyook university
삼육보건대학교|sahmyook health university
백석대학교|baekseok university
백석문화대학교|baekseok culture university
경남대학교|kyungnam university
국립경국대학교|andong national university|gyeongkuk national university|gyeongbuk provincial college
동서대학교|dongseo university
남서울대학교|namseoul university
동명대학교|tongmyong university
대진대학교|daejin university
상지대학교|sangji university
배재대학교|pai chai university|paichai university
부산외국어대학교|busan university of foreign studies
목원대학교|mokwon university
덕성여자대학교|duksung womens university
광주대학교|gwangju university
국립목포해양대학교|mokpo national maritime university
국방대학교|korea national defense university
경운대학교|kyungwoon university
경일대학교|kyungil university
광주여자대학교|kwangju womens university|gwangju womens university
강남대학교|kangnam university
대구한의대학교|daegu haany university
경인교육대학교|gyeongin national university of education
서경대학교|seokyeong university|seokyung university
인천대학교|incheon national university
나사렛대학교|korea nazarene university
동덕여자대학교|dongduk womens university
서울시립대학교|university of seoul
강릉원주대학교|gangneung wonju national university
숙명여자대학교|sookmyung womens university
대한민국 육군사관학교|korea military academy
성신여자대학교|sungshin womens university|sungshin university
홍익대학교|hongik university
우석대학교|woosuk university
전주대학교|jeonju university
한국외국어대학교|hankuk university of foreign studies
한경국립대학교|hankyong national university
대구보건대학교|daegu health college
호서대학교|hoseo university
김천대학교|gimcheon university
광주보건대학교|gwangju health university
동남보건대학교|dongnam health university
한남대학교|hannam university
세명대학교|semyung university
경동대학교|kyungdong university
가야대학교|kaya university
대전보건대학교|daejeon health institute of technology|daejeon health university
대구교육대학교|daegu national university of education
한국공학대학교|tech university of korea|korea polytechnic university
수원대학교|university of suwon|suwon university
수원여자대학교|suwon womens university
수원과학대학교|suwon science college
청주대학교|cheongju university
청주교육대학교|cheongju national university of education
서울여자대학교|seoul womens university
부산교육대학교|busan national university of education
광주교육대학교|gwangju national university of education
진주교육대학교|chinju national university of education
춘천교육대학교|chuncheon national university of education
전주교육대학교|jeonju national university of education
마산대학교|masan university
극동대학교|far east university
경찰대학|korean national police university
한국방송통신대학교|korea national open university
겐트대학교|ghent university global campus
남부대학교|nambu university
한서대학교|hanseo university
선문대학교|sun moon university|sunmoon university
신한대학교|shinhan university
신라대학교|silla university
호남대학교|honam university
한국체육대학교|korea national sport university
한국교원대학교|korea national university of education
우송대학교|woosong university
한성대학교|hansung university
서원대학교|seowon university
영산대학교|youngsan university
한국기술교육대학교|korea university of technology and education|korea university of technology & education|koreatech
세한대학교|sehan university
한국에너지공과대학교|korea institute of energy technology|kentech
한동대학교|handong global university|handong university
중부대학교|joongbu university
한국항공대학교|korea aerospace university
청운대학교|chungwoon university
안양대학교|anyang university
용인대학교|yong in university|yongin university
안산대학교|ansan university
호원대학교|howon university
한국개발연구원국제정책대학원대학교|kdi school
춘해보건대학교|choonhae college of health sciences
창신대학교|changshin university
한신대학교|hanshin university
한세대학교|hansei university
중원대학교|jungwon university
한양여자대학교|hanyang womens university
초당대학교|chodang university
송원대학교|songwon university
위덕대학교|uiduk university
한라대학교|halla university
예수대학교|jesus university
평택대학교|pyeongtaek university
협성대학교|hyupsung university
성결대학교|sungkyul university
성공회대학교|sungkonghoe university
한국농수산대학교|korea national university of agriculture and fisheries|korea national college of agriculture and fisheries
한국전통문화대학교|korea national university of heritage|korea national university of cultural heritage
공군사관학교|korea air force academy|republic of korea air force academy
해군사관학교|republic of korea naval academy|korea naval academy
신경주대학교|gyeongju university
영진전문대학교|yeungjin university
경복대학교|kyungbok university
유원대학교|u1 university
한국예술종합학교|korea national university of arts
한국뉴욕주립대학교|suny korea|state university of new york korea
한국조지메이슨대학교|george mason university korea
국립암센터국제암대학원대학교|graduate school of cancer science and policy
`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, " ?");
const RULES: { school: string; re: RegExp; n: number }[] = [];
for (const line of LIST.trim().split("\n")) {
  const [school, ...rest] = line.split("|"), names: string[] = [];
  // "… | daejeon"처럼 앞뒤에 빈칸이 있는 구분은 문장 부호를 뜻함
  for (const p of rest) p.startsWith(" ") && names.length ? names[names.length - 1] += "|" + p : names.push(p);
  for (const p of names) RULES.push({ school, re: new RegExp("(?<![a-z])" + esc(p.replace(/\s*\|\s*/g, " | ")) + (p.endsWith("college") ? "(?![a-z]| of )" : "(?![a-z])")), n: p.length }); // "○○ College of Medicine"을 전문대로 잘못 잡지 않게 함
}
RULES.sort((a, b) => b.n - a.n);

export function plain(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f'’‘`´]/g, "").toLowerCase().replace(/[-‐‑–—_]/g, " ").replace(/\bst\./g, "st")
    .replace(/\buniv\b\.?/g, "university").replace(/\bnatl\b\.?/g, "national").replace(/[^a-z0-9& ]+/g, " | ").replace(/\s+/g, " ").trim();
}
const cache = new Map<string, string[]>();
/** 소속 문장 하나에 나온 대학들. 한국 주소가 아니면 빈 목록 */
export function schoolsOf(aff: string): string[] {
  const hit = cache.get(aff); if (hit) return hit;
  let s = plain(aff); const out: { at: number; school: string }[] = [];
  if (/korea/.test(s) && !/(north korea|democratic peoples republic|dprk|pyongyang)/.test(s)) {
    for (const r of RULES) for (let m = r.re.exec(s); m; m = r.re.exec(s)) { if (!out.some((o) => o.school === r.school)) out.push({ at: m.index, school: r.school }); s = s.slice(0, m.index) + "#".repeat(m[0].length) + s.slice(m.index + m[0].length); }
  }
  const list = out.sort((a, b) => a.at - b.at).map((o) => o.school);
  if (cache.size < 20000) cache.set(aff, list);
  return list;
}
