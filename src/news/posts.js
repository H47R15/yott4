// News articles. Newest first. Body blocks: { p } paragraph, { ul } list, { cta } contact line.
// `legacy` lists the old Wix URLs (hatris.wixsite.com/yotta/...) so links shared on socials still resolve.
export const POSTS = [
  {
    slug: 'playstation-network-cards',
    legacy: ['/single-post/2016/09/12/war-night-level-pack-coming-soon'],
    date: '2017-06-19',
    lang: 'it',
    title: 'Carte PlayStation Network',
    cover: '/news/psn-cards.jpg',
    excerpt: 'Abbiamo le carte PSN! Contattaci per ricevere la lista ordini.',
    tags: ['PlayStation', 'PSN', 'Cards'],
    body: [
      { p: 'Abbiamo le carte PSN!' },
      { cta: 'Per ricevere la lista ordini, contattaci!' },
    ],
  },
  {
    slug: 'playstation',
    legacy: ['/single-post/2017/06/12/the-future-of-the-gaming-industry'],
    date: '2017-06-14',
    lang: 'it',
    title: 'PlayStation',
    cover: '/news/playstation.jpg',
    excerpt: 'Ordina console, accessori o giochi per PS con noi ora!',
    tags: ['Gaming', 'Future', 'News'],
    body: [
      { p: 'Ordina console, accessori o giochi per PS con noi ora!' },
      { p: 'Yotta ha una vasta gamma di giochi per le console PlayStation.' },
      { cta: 'Per ricevere la lista ordini, contattaci!' },
    ],
  },
  {
    slug: 'e3-il-confine-tra-gioco-e-realta',
    legacy: ['/single-post/2017/06/19/e3-il-confine-tra-gioco-e-realtá', '/single-post/2017/06/19/e3-il-confine-tra-gioco-e-realta'],
    date: '2017-06-01',
    lang: 'it',
    title: 'E3: il confine tra gioco e realtà',
    cover: '/news/e3-2017.jpg',
    excerpt: 'Dal 13 al 16 giugno a Los Angeles si è svolta l’E3: gli annunci più interessanti dal mondo del PC gaming.',
    tags: ['E3', 'Gaming'],
    body: [
      { p: 'Dal 13 al 16 giugno si è svolta a Los Angeles l’E3 (Electronic Entertainment Expo), evento dell’anno non solo per gamer, cosplayer e tutti i fan del divertimento digitale, ma anche un momento importante per gli sviluppatori: durante le conferenze stampa sono stati fatti vari annunci che, a modo loro, anche quest’anno rivoluzioneranno il significato del termine “giocare”. Oltre 50.300 persone hanno partecipato ai tre giorni di esposizione, e 17 milioni di persone hanno postato, commentato e messo like, per un totale di 41 milioni di interazioni sui social network.' },
      { p: 'Durante la conferenza dedicata al PC gaming è stato possibile assistere a diversi trailer di giochi che ci accompagneranno per il resto del 2017 e anche nel 2018.' },
      { ul: [
        'Nuove estensioni per il gioco di strategia XCOM 2: War of the Chosen;',
        'Multiplayer online e altri miglioramenti per il già conosciuto Age of Empires;',
        'Il nuovo trailer di BattleTech preannuncia battaglie di mercenari tra i vari sistemi stellari, al servizio di dittatori, lord e dame di nobili casati;',
        'Gli sviluppatori di ARMA, Bohemia Interactive, hanno annunciato l’arrivo di Ylands, che supporterà il modding tramite un editor in-game;',
        'Lawbreakers, sviluppato dallo studio fondato da Cliff Bleszinski, sarà venduto per PC e PlayStation al prezzo di 29,99 $ a partire dall’8 agosto;',
        'Ooblets presenta il suo divertente e bizzarro trailer;',
        'Sea of Thieves arriverà in versione PC e Xbox One nel 2018;',
        'Infine Tunic, una simpatica e adorabile volpe, sarà la protagonista del gioco presentato durante la conferenza Microsoft e ci accompagnerà nel 2018.',
      ] },
      { p: 'Si prospetta un anno pieno di novità e noi di Yotta vi terremo aggiornati!' },
      { p: 'Riferimenti: actugaming.net, polygon.com, e3expo.com, vg247.com.', small: true },
    ],
  },
];

const safeDecode = (s) => { try { return decodeURIComponent(s) } catch { return s } };
const strip = (s) => safeDecode(s).normalize('NFC').toLowerCase().replace(/\/+$/, '');

export const postBySlug = (slug) => POSTS.find((p) => p.slug === slug);

// Old Wix paths (with or without the /yotta prefix) -> new /news/<slug> path.
export function legacyRedirect(path) {
  let p = strip(path);
  if (p.startsWith('/yotta')) p = p.slice(6) || '/';
  if (p === '/') return '/'; // the old Wix home page, /yotta
  if (p === '/novita' || p === '/blog') return '/news';
  const post = POSTS.find((x) => x.legacy.some((l) => strip(l) === p));
  return post ? `/news/${post.slug}` : null;
}
