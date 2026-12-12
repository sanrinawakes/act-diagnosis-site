export const AWAKES_NAVIGATOR_INTERESTS = [
  { id: 'self-understanding', label: '自分を深く知りたい', description: '考え方や感情、価値観を見つめ直す' },
  { id: 'relationships', label: '人間関係を見直したい', description: '人との関わり方や違いを学ぶ' },
  { id: 'meditation', label: '瞑想やONENESSに関心がある', description: 'ONENESSでの体験や学びを知る' },
  { id: 'health', label: '身体や健康について学びたい', description: '身体を動かすことや食生活を考える' },
  { id: 'self-care', label: 'レイキに関心がある', description: 'レイキの考え方を学ぶ' },
  { id: 'business', label: '仕事に強みを活かしたい', description: '自分の強みと仕事への活かし方を学ぶ' },
  { id: 'money', label: 'お金について学びたい', description: 'お金や資産形成について学ぶ' },
  { id: 'ai', label: 'AIを活用したい', description: '仕事や日常、コーチングでの使い方を学ぶ' },
  { id: 'expression', label: '自分らしい表現を見つけたい', description: '印象づくりや自分らしさについて学ぶ' },
  { id: 'calendar-learning', label: '暦を使った学びに関心がある', description: '九星気学やマヤ暦を学ぶ' },
  { id: 'dialogue', label: '講師の話をじっくり聞きたい', description: '対談から興味のある学びを探す' },
] as const;

export type AwakesNavigatorInterestId = typeof AWAKES_NAVIGATOR_INTERESTS[number]['id'];

export type AwakesCourseRecommendation = {
  id: string;
  title: string;
  href: string;
  reason: string;
  format: 'リアルタイム' | 'アーカイブ受講';
};

const AWAKES_MEMBER_ARTICLE = 'https://awakes1.tokyo/sp/EPF3130F/ZegCYNDX/member/page.html';
export const AWAKES_MEMBER_COURSES_URL = `${AWAKES_MEMBER_ARTICLE}?id=UYXPjhmT`;

// Review new entries against the current member site's 「AWAKES授業」 index and
// published course notices. The IDs are shared course articles, not individual URLs.
const courses: ReadonlyArray<Omit<AwakesCourseRecommendation, 'href'> & {
  memberPageId: string;
  interests: readonly AwakesNavigatorInterestId[];
}> = [
  {
    id: 'nlp-coaching',
    title: 'NLPコーチング',
    memberPageId: '3zBj7HPU',
    format: 'アーカイブ受講',
    reason: '考え方や行動のパターンに目を向けたいときは、NLPとコーチングを学ぶ講座が候補です。',
    interests: ['self-understanding'],
  },
  {
    id: 'demartini-method',
    title: 'ディマティーニメソッド',
    memberPageId: 'ZVDKd2Wx',
    format: 'アーカイブ受講',
    reason: 'ものごとの捉え方や、自分が大切にしている価値観を見つめる学びです。',
    interests: ['self-understanding'],
  },
  {
    id: 'adler',
    title: 'アドラー心理学',
    memberPageId: 'Tm3NA2QT',
    format: 'アーカイブ受講',
    reason: '身近な人との関わり方を、アドラー心理学の視点から考えたい方に合う講座です。',
    interests: ['relationships'],
  },
  {
    id: 'kosei-gaku',
    title: '個性學',
    memberPageId: 'BdBZ7IbD',
    format: 'リアルタイム',
    reason: '自分と相手の個性の違いを知り、人との関わり方を考える手がかりになります。',
    interests: ['relationships'],
  },
  {
    id: 'ekam',
    title: '最先端脳科学EKAM',
    memberPageId: 'RZxqGHqW',
    format: 'リアルタイム',
    reason: 'ONENESSのプログラムでの体験や、そこで得た気づきの紹介を聞きたい方に合う講座です。',
    interests: ['meditation'],
  },
  {
    id: 'reiki',
    title: 'レイキヒーリング',
    memberPageId: 'z2ZM5jPt',
    format: 'アーカイブ受講',
    reason: 'セルフケアの話題としてレイキに関心がある方は、講座の案内をご覧いただけます。',
    interests: ['self-care'],
  },
  {
    id: 'oneness-yoga',
    title: 'AWAKESヨガ by ONENESS YOGA',
    memberPageId: 'rbQTdIJS',
    format: 'リアルタイム',
    reason: '呼吸や瞑想とあわせ、太陽礼拝を取り入れたヨガを学びたい方に合う講座です。',
    interests: ['health'],
  },
  {
    id: 'chokatsu',
    title: '腸活',
    memberPageId: 'E5IJFCgy',
    format: 'アーカイブ受講',
    reason: '腸の健康や、ふだんの食生活をテーマにした学びを探している方に合う講座です。',
    interests: ['health'],
  },
  {
    id: 'reverse-aging',
    title: 'リバースエイジング',
    memberPageId: 'DWc6O2gJ',
    format: 'アーカイブ受講',
    reason: '年齢を重ねることと健康をテーマにした講座です。分子栄養学にも関心がある方の候補になります。',
    interests: ['health'],
  },
  {
    id: 'wealth-dynamics',
    title: 'ウェルスダイナミクス',
    memberPageId: 'yz6PRS3A',
    format: 'リアルタイム',
    reason: '自分の強みに目を向け、それを仕事やビジネスにどう活かすか考えたいときの候補です。',
    interests: ['business'],
  },
  {
    id: 'awakes-biz',
    title: 'AWAKES Biz',
    memberPageId: 'pZ3UFFQM',
    format: 'アーカイブ受講',
    reason: '仕事で使える考え方や実践を、ビジネスのテーマから学びたい方に合う講座です。',
    interests: ['business'],
  },
  {
    id: 'affiliate-academy',
    title: '富の構築（アフィリエイトアカデミー）',
    memberPageId: 'NW11FuKD',
    format: 'アーカイブ受講',
    reason: 'AWAKESの紹介制度の仕組みや、紹介の進め方を学びたい方に合う講座です。',
    interests: ['business'],
  },
  {
    id: 'money-and-assets',
    title: 'お金・資産形成',
    memberPageId: 'e46ABc5D',
    format: 'アーカイブ受講',
    reason: 'お金との向き合い方や資産形成を学ぶ講座です。金融教育に関心がある方の候補になります。',
    interests: ['money'],
  },
  {
    id: 'ai',
    title: 'AI',
    memberPageId: '2yp49dKI',
    format: 'アーカイブ受講',
    reason: '生成AIを仕事などでどう使うか、活用のヒントを学びたい方に向いています。',
    interests: ['ai'],
  },
  {
    id: 'act-ai-coaching',
    title: 'ACT診断×AIコーチングBot活用塾',
    memberPageId: 'tITa4GYb',
    format: 'アーカイブ受講',
    reason: 'ACT診断の結果を日常にどう活かすか、AIコーチングBotへの質問例とあわせて学べます。',
    interests: ['ai', 'self-understanding'],
  },
  {
    id: 'image-consulting',
    title: 'イメージコンサルティング',
    memberPageId: 'rGrqH5Ee',
    format: 'リアルタイム',
    reason: '自分の魅力の伝え方や、周囲に与える印象について学びたい方に合う講座です。',
    interests: ['expression'],
  },
  {
    id: 'women',
    title: '女性性開花',
    memberPageId: 'Da9QMrHH',
    format: 'アーカイブ受講',
    reason: '女性性をテーマに、自分らしさについて学びたい方の候補です。',
    interests: ['expression'],
  },
  {
    id: 'kyusei-kigaku',
    title: 'いちばんたのしい九星気学',
    memberPageId: '2AHI63VF',
    format: 'リアルタイム',
    reason: '生年月日をもとに自分の九星を調べる、九星気学の学びに関心がある方に向いています。',
    interests: ['calendar-learning'],
  },
  {
    id: 'maya-calendar',
    title: '金運覚醒マヤ暦',
    memberPageId: 'ECDjKSV6',
    format: 'リアルタイム',
    reason: 'AWAKESで紹介されているマヤ暦の学びを知りたい方に合う講座です。',
    interests: ['calendar-learning'],
  },
  {
    id: 'dialogue',
    title: '三凛さとし × 講師対談',
    memberPageId: 'cqsenzd0',
    format: 'アーカイブ受講',
    reason: '三凛さとしと各分野の講師の対談から、興味を持てるテーマを探せます。',
    interests: ['dialogue'],
  },
];

export function getAwakesCourseRecommendations(interestId: string): readonly AwakesCourseRecommendation[] {
  return courses
    .filter(course => course.interests.some(interest => interest === interestId))
    .slice(0, 3)
    .map(({ id, title, memberPageId, reason, format }) => ({
      id,
      title,
      href: `${AWAKES_MEMBER_ARTICLE}?id=${memberPageId}`,
      reason,
      format,
    }));
}
