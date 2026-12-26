// Angry Terds: the service worker of the site (terds.ruv.io). It keeps the game on the device, so that it plays with
// no connection. tools/site.mjs fills in the build's name and its list of files: path -> [bytes, sha256].
//
// One store per build ("terds-<build>"). A file enters the store only if its bytes are the ones the list names, so a
// store never holds a mix of two releases. The page is always answered from the store of the build that is running:
//   first visit   the start of the game is stored while it loads; the page then asks for the rest in the background
//                 (web/src/offline.js) and says in Settings when all of it is here
//   later visits  everything comes from the store, with or without a connection
//   a new release its worker stores the new start beside the old one and waits. The running game is not touched. The
//                 next visit starts it (web/site/start.js), and the old store is dropped
const BUILD = 'ed3691ad7596';
const FILES = {"app.js":[538437,"71fbcd92adb6b06bf2a3cb7261b2511704decb3594caebb930bf8b9881732926"],"art/banner.webp":[6246,"c2e62b975977d76b5081e4d92775fc44eef3ec5f41671bd10930a1cab3707c3a"],"art/boar_body.webp":[23416,"276aa6c8513ed4b1896565ac7a4fd225755f5132e95cd9d0832afb0ff59d1af5"],"art/boar_lids.webp":[2472,"078405c00f85f91d4eac6123458c2092c2ca12e429bf33b7a733a09def18e567"],"art/boar_part.webp":[8394,"580becc1c4eefd662efe1b131b229242c17a89e40a212ee8a5599ea2d6e80ea6"],"art/boar_tail0.webp":[7206,"e7528f72903524e8bd6948da93ff3e67f7d3dbc0fdd882ec050a017db3e60b10"],"art/boar_tail1.webp":[7782,"ea61fd7bc91304fe1cfc6885dea0501f246952e0cc51df14bc3d949993edfe35"],"art/bowl.webp":[2332,"5731a583351ee76bdf8728cf544c1e14b65768480b58fd156b2a33c449e1e6f6"],"art/btn_back.webp":[3900,"e27768603b833b4020e94aab8095d888fd895c34b1dcd3c344fa3d3a93bdcfb5"],"art/btn_gear.webp":[7302,"468f53e5c4c41056d415f49d5666fb5b136d9fe09008fd2ec26a212621d8f7da"],"art/btn_map.webp":[7698,"2bf57c0b7d9002d7585ad941dd63b644330fbd61754c83f35f8e030b4aaf84ab"],"art/btn_pause.webp":[4340,"5611dee200d99576f10751950d8ab3299dc6e5f5a146b8dffa12899eacce7d5a"],"art/btn_play.webp":[20524,"04f312e6f57aa97061aa267c8894178c09abb4e21ffb6a3940eb46d80cb47275"],"art/btn_trophy.webp":[6876,"ef4709eda1c74775b5795ddbf4a81fdc1471483b20c1d102d04c6a0eab83ace2"],"art/bucket.webp":[4628,"c44ba2d4c72cdc36221c8f332a964eb276021242b82925bf357b532656346e10"],"art/buoy.webp":[1584,"41aabb75c3ee341223f26dc95c208711c1a82823f76f2eeaf3cafc2c437f19b6"],"art/cabin.webp":[55446,"079c8d0730a76d443c143b8d6f85a5301d5194f5e8574048a1f2bd9b9b719c50"],"art/chain.webp":[2636,"ef7423c68c4ef47e1f7b40862ee457be7124f31ebea9004a63b628ca4f06476b"],"art/cliff_0.webp":[41616,"ad04cc3e97ec4f45f1631c5fe871349bc628ae813c7e625d6ac0e7db878c6439"],"art/cliff_1.webp":[18856,"f2f3013a779322dd73fc54c171a79abc5090112d59df18729e253abb4a615a0f"],"art/cliff_2.webp":[38728,"b34fd52b1df32a80316e4d5df04127f075e5a665207ac543c7c6c1d9ec826820"],"art/cliff_3.webp":[30614,"8aba0ead5a009ee1b9f16430787620b891188299b8ea0c416f07bf475bfd09f5"],"art/cliff_4.webp":[41928,"2d50a40ca32b054f32a7f2f87f6271dae8f4fe0d01092a297158902865b680e4"],"art/cloud_a.webp":[1910,"eadfc3a3459d0319edcc8b8f5e853c5c53c6b4c3332a7fe6010a61f509db914d"],"art/cloud_dark.webp":[5578,"4516411f865e13c3fa2d5e43dee527975c68e5fbea5612c31dc517a8671da417"],"art/cracks_1.webp":[1518,"44187ddc5d775109d3f764d27f996aa35196b00a68f6f180f289704fe8a3e6ba"],"art/cracks_2.webp":[1980,"a692da0ae2901518a75b0fe3a16c599c1e6d14c16fa35bd05e750b5617ee2bfe"],"art/crate.webp":[2224,"f39795fc9ef8c7d35d94657ecf87028a494bc3378d2d3fd0db36da52775dc87a"],"art/drain_rim.webp":[7578,"49a0d402dc6a27f46d968b714965d97a7c1fdb557019b43c81e97862dfcbe113"],"art/drain_swirl.webp":[6410,"8f423aacb4b77c657d6390c16f0c125e82d5ff272604ad870825d1f637b17a42"],"art/dung.webp":[4110,"9437ef1a34bec966f53669f7724f1f98fbdc263f43015d85841b60cceab19d46"],"art/flame.webp":[2580,"239cfe5b7aab5eb6fe4789e21631ab633444a4904a7f4161ae491d04f6aec359"],"art/gate.webp":[14116,"402b82ee3e97c28ab5318d2a77daeb1b4d6367a01787e475fad95a914090e2b2"],"art/ice.webp":[1514,"5258be2a501bc18d9efe877760fdca408501c7c83063baac9608d414ec7501f0"],"art/ice_pillar.webp":[4612,"78d1c75f199183dd1618c1fcb5ab1c02586296c8ac0f73ca80765d2cf5c286a5"],"art/ice_tall.webp":[1924,"41a364b6ad97f4b16ad630a12754c47a5baad9d00299fcf5b7298e658a23195f"],"art/isle_0.webp":[40198,"e3cd461b2e9c58967c4cdf02ee78a322a24fb0b767a2ef77b028b36c2a740a3e"],"art/isle_1.webp":[18420,"88d65363e9059d17687a71278b381e794b695a9378eba420d0d010b808ff095d"],"art/isle_2.webp":[49326,"969144675bb3aaa50d438fa6771a3fd63538a2a7eae8c7d184748a21d4b9630f"],"art/isle_3.webp":[38412,"cc48459d072f105fd1697261b2b605eb367bca55ea248f918f2b38f40eeb4d41"],"art/isle_4.webp":[40138,"bbe97255baaac2e98df4179a995319bb511560effd94141e6a22757bd5ae9e1f"],"art/jet_0.webp":[1576,"fe81e0977d01546caaa17548fbc6853dc5cf82697531d0d86774146eee332369"],"art/jet_2.webp":[1738,"7c64d4241611396def1bf1094a76566b0980809b62de74127d9740ee92eee19c"],"art/jet_3.webp":[2498,"7cb21ce23ca9695c8754e832750ea55c8a6313b337a02bb1e9958b8c5d27f689"],"art/jet_4.webp":[1384,"75e3b91ae38c88a333840e785a914e0a645feded508d63d63c91777f63c25785"],"art/king.webp":[35702,"b799d1aef9ce80b44c6d79fc9d45a5515ed9868d0efcee5d89bfa0f9f029a07b"],"art/liquid_0.webp":[5832,"ea898e654d5cf59f90452854a86b52851c2a9694d1b9bd694c0a0cd651202d07"],"art/liquid_1.webp":[5502,"659c86e348430398b1793ec8e613b1e320cbe0b2f0aa0dac9ed812e945adb07d"],"art/liquid_2.webp":[5366,"b46580c1e3be2340a924504439d13fc23748250e6dde26bde101babe4bc38c60"],"art/liquid_3.webp":[1186,"e2ed75a1423cfabe50fa47e64f8aa51d83acd0cdb36ad56fc93069e40ddbeb04"],"art/liquid_4.webp":[2718,"b76c8a09ef2c93e489ec7fb8843bd70de16be851d2ae3fa8e81bd61b73c9fd82"],"art/llama_body.webp":[19664,"5f35bc3fec7e6e7200188ec043285ceb3ed73c7e820c9a064e5aa69939e3aa74"],"art/llama_part.webp":[18414,"cc8045d792bd536efb19c53a472e16663e5b96332e0a58ecfcee1a605b792987"],"art/llama_tail0.webp":[13272,"954c40691e4dc9c4f1a21e8a7ef7b1fc86c941a3487b1320cc452b72af611ca8"],"art/llama_tail1.webp":[8712,"2b8276394954cab0aca3d46f7dceb17f2e50bf5b748c70d45d9dba93cecbf12e"],"art/logo.webp":[39760,"b10bf78257aeeb37c6b758f6b1e9ed51ca2190f0d4cc44468ca1aaf912a6ec9b"],"art/monkey_body.webp":[23096,"7d9209d7d8734aaa5dbe7760e0f7dd07234baac78f6eec077fed6b71dbf840b9"],"art/monkey_head.webp":[5276,"36b0f55bd2850e23b26684ad2bd82af35c91f74abc160f1d53974531a7e3c227"],"art/monkey_lids.webp":[2902,"67184aa68adea6f481dcddde23100604d404702a22cc593ed3da2cb1e46e4af9"],"art/monkey_part.webp":[8788,"36cb4b5e0930b20125172d32f0622a1b49eed932a0f07303d73f1b353b7c7524"],"art/monkey_tail0.webp":[7220,"7c8b4a27af5b43f6ac572dc8c325a178cac57994d005f6ad3a6ead82b2ab6e73"],"art/pad.webp":[4888,"616b6f63916e727e98da1d65cb9fb1b8ee461a33d14b5ca5c21bfb2d6b86d370"],"art/pie.webp":[5090,"11551a51344ddce22676167a4a7a58e5bf4633486617c91052bdad3a784c10a2"],"art/plank.webp":[1288,"65bce90229ab3b3e2a4ea7b8487cf6cbd9d6581fbc32e788650c39a48c38ccf6"],"art/plate_0.webp":[106620,"a3dc2f36fc1c795a27dd9fcf06f468fca0fb83b88a075d6451f539619e13eff3"],"art/plate_1.webp":[141986,"745c04f9fdeda671a74614b1bd68b037a25ad3d1a87dc2e985d1c4b572a3258e"],"art/plate_2.webp":[158112,"fbc67b56a820a6090c9717d4e73dfd68c2ff00419d5f23def5ec3ac31c9867bf"],"art/plate_3.webp":[144654,"4e81f1d095aca8a493bc025d4975ff2a0388813af39a14c5c3d9ebc183368f55"],"art/plate_4.webp":[78940,"e8a6269d6a9491050fa075c632f9746bcd0183f241e5bb562a97cf55574fd078"],"art/poop.webp":[5870,"513f4a13ec89960f5baafc2a11cef72c2d1e3a703ca5b8636c19df845815aa57"],"art/poop_ring.webp":[4550,"002809690d065bf4184a31565992badf3f682fdeb4b16844ac68a0e7d1071de8"],"art/post.webp":[1094,"5ede65d8f6aaaef5b765c1b4cfa88e86975e9339a8253c382759ec69aea838ee"],"art/potty_a.webp":[4490,"d75a5a4ef9feafc674d198d796263d6719d1e53b6910d08f38ecc92620e9a18f"],"art/potty_a_lids.webp":[1398,"0f605e3c2c5dde650e5214b23a936d96deef81aeb3734f8af95c8cb9e1de7ec7"],"art/potty_b.webp":[4286,"5682f61840266dce6faa3532433c4453f48d9e8092457c00a90a8a02aaa76974"],"art/potty_b_lids.webp":[1428,"08008003e1e32cf6a6b92eac40334208e429279c8fa3bb780a843f699a624dc2"],"art/potty_c.webp":[4358,"77e5874749755dbb4e38c5804fc4eef1e91301c06d94fcf9989fbfd84eed37fa"],"art/potty_c_lids.webp":[1424,"f849b05002561f2f136c0bfe03c5a5567028542888455bab9b70d863186e2db5"],"art/puff.webp":[672,"0adde16ef96f150635165be07553470ba21944fca342ef8f306927b2d9a43ff3"],"art/puke.webp":[2714,"770cd4f878fa9a1758edae361fb064039fd4ddb06377d33e0e3c8f0f4ec741a6"],"art/raccoon_body.webp":[34772,"8c3e6369e3a7464bef1673b4cea0a98b0474da6bda902fc6cb8a023fc296270f"],"art/raccoon_lids.webp":[2230,"939e47cb2fca12af407f5627103e710148e2b343d5971d66098f27b6b05a24ab"],"art/raccoon_part.webp":[9428,"cfe12779e2ebcf941d76dfc31fd55fe5232cd43467d17b508613d6eb1cca6df8"],"art/raccoon_tail0.webp":[13858,"4c06ed325d96bd46eae1d6a80b398a7b9683a9df478025b92ace581e0bd0ea5a"],"art/rollo.webp":[4162,"d3c122606d8fd58f095f11af8246f95eb74bfd690ba24bba0869c85312207960"],"art/runs.webp":[5702,"2a89e8bcd873e640a6c133726f3840b2abab48fcd08a4c7ffbc085e03df6a304"],"art/shard_a.webp":[868,"3484b51ea825e25162e2acc121eb093c2af6dbf3b45c6ac4dc7bd781ed98c018"],"art/shard_b.webp":[666,"fe9dc21a83970d8178e0fadde2011e8b4a5361650a7989188caa5e449f96f14c"],"art/shard_c.webp":[800,"9d2a5052a3e985c5213fc8d0c103e16e649776df2b5b70701e52733d6d0dccb8"],"art/shard_d.webp":[532,"adee346c49b7292353cc86b759106e04b8ebafef368ed10790ac0514e3dc6562"],"art/spit.webp":[1384,"1f079572b1188fe0592eba762ccaeedc0e98a8e13aedaa514dfaf49dda544857"],"art/splat_puke.webp":[4458,"77f1549805cdfab09474e8d6094607ea73b80321ab81de6ec96c698b234b1188"],"art/splat_runs.webp":[4740,"0730c2020f5848f3d1110605dd4fee7301aa1a2026d4ad338298a2a2f5e95d4d"],"art/splat_spit.webp":[3660,"b1c5e92c15d069bc6510678f7fea583a2dde85155c614b8f0c6ff05505e3c10a"],"art/spritz.webp":[4318,"bf5b0243591dc9b3b4362ba7e5295465c779a32f38409a30a9921979b3513f0b"],"art/star.webp":[1474,"06b8b27bccc52bc4167dc2af7305630ce8a9f03cca9356aea945ad18d9646a1e"],"art/stone.webp":[2260,"68710db8a7e18bfb52b6e9ad89d930d8af60df93fda6d892721cf49b35c2d60a"],"art/strip_0.webp":[22584,"454eeff262932df7cb8a7e57fc369d5389bfa8931c1201634620fa46e1f6febc"],"art/strip_1.webp":[9922,"f0de24255b08b4d26733bf42f99f76bf2bf9c134adf686a7ae1da65ff656f2d7"],"art/strip_2.webp":[31018,"95f7d169829ff993318fdf2d503087ea4056f10735c50cfa912779a852b1ed32"],"art/strip_3.webp":[14184,"fe2df570446fcfb2eef96d1930e7e6fd293a4a290f36f9f40cd6e297af734163"],"art/strip_4.webp":[23248,"37441b285c70cb045a1343712387acd46dfdbcc08bed7b8ff45352533fe108da"],"art/tile_blank_off.webp":[4602,"de2ee0437337da27d175f459c5a8309fa68af1f325189750a64f8ba804f2cbb0"],"art/tile_blank_on.webp":[5248,"6b88fc4f729dd7ba47b3992f5fba5f80e94320e48f43792e125e1a1d81420d1a"],"art/tile_poop_off.webp":[11472,"a401494ec689c914c4d1541930ffcf8382761e8aeb8cb80e504e57b4a2bdf928"],"art/tile_poop_on.webp":[11260,"1d31ec592b9bbcf06480a0e85f28c68d821aa3cbdb6934fc9888480ea4e00357"],"art/tile_puke_off.webp":[11216,"7246be81c958078fc9f84f7a2d355a6a71410d6a29c1deb84d59dc43a49ed430"],"art/tile_puke_on.webp":[10476,"e2692259f39d0e147ba6a4af587e336eadc2b9436e58ad9a9c75d44bd5685113"],"art/tile_runs_off.webp":[10696,"8e4ccc7b416b37075a5696247e4ad31bbff4d5e49075f33e974cedb54338cee3"],"art/tile_runs_on.webp":[10668,"e775a06a651a7f6bcec7d468396a10fd2d65b930f02d0bfed4284fbbe35abeea"],"art/tile_spit_off.webp":[10052,"1017eafed9696d0b77de282b72a51bf4448c147d5bfe452878c387d607831abe"],"art/tile_spit_on.webp":[10564,"4ac37f9146f02144c7aeba233c8653d42c07ac9b8ce2bbe71276a9a2f83e212e"],"art/title_bg.webp":[272994,"ff8e3179b4df8ced08c81ff4f1e832db3ca4c235207c728216f1e47d1b92ae35"],"art/tnt.webp":[3356,"4f2bf341c67b0c740ae991f88fe717c85137667880c85312c0e0f4941bd9616f"],"art/wheel.webp":[65560,"5aa9ac67ab23e2b53047aaaa3027d89cbf896af3e85e57c195e13faa3e23663b"],"art/wheel_hub.webp":[6916,"b204296e581c0010f28e9a24d366972423598a2743df2b130f9fe677b97c0bf9"],"art/wheel_leg.webp":[10148,"8ebed7158403dde1cb90e1b48020421153e1dbb8823bf9b953f32959cd52e131"],"audio/boss.mp3":[319470,"ba4e7542e04b54f084a73ff4546303e585277a0164741a7de0bfa0d4ab86b854"],"audio/sfx.mp3":[845106,"ae929ea1d4a431ff6b531bde150b4dc7971f3e5046be259dea4f62e14daa4a21"],"audio/title.mp3":[398464,"2b814045f6c77286408dd87eaeb4eeeddaaea7a2ebbc59d9a060ee450fb33de0"],"audio/world0.mp3":[434827,"5aaef0472e7fbe927f99b49236db33ec090f653cf1c396e5194550487efb1923"],"audio/world1.mp3":[468681,"4951e7532253142c04f7a2ac43eab01ac2f495f02e3281055e720f4ab5fb8a47"],"audio/world2.mp3":[373700,"28648bd3e4f5dda52987a7de1c3567a05933eab063713bd760def13e1c27b6f4"],"audio/world3.mp3":[357086,"a55df50d061cc6c8e45ca08c43ce714bd6168d8e672e0c462f7620212fea8ba9"],"audio/world4.mp3":[337024,"cc415500b575b0e33bcfaaaeef8a38aa648f206cda55b87ecb36fbe39b947cb8"],"core.wasm":[981823,"514cfffe873f9dc25f697456b4392dded832abbfebd4a0353674ebebaf900773"],"icons/apple-touch-icon.png":[27773,"e28fbe6c7dfce0f99cf3644e24104625fd07e7c94f8ff29ba27438168360fccd"],"icons/icon-192.png":[31037,"c6ec6ee54f2239711a571c8c42e9350476805ea948fac27c9b58a6d631437bc6"],"icons/icon-512.png":[139944,"07978253cba5c879f93a875ddc235a09d55fc23e14611936d61c4c93be7875e0"],"icons/maskable-192.png":[25129,"2c6f90b0673418234c4e3e813361828c39517b9d2bded07fa330a7c28ec54ed0"],"icons/maskable-512.png":[108711,"e4698e0356942f5a77646c89ff3784a17c982aac1777dad8bc6009b09b8f62b4"],"index.html":[235661,"2761db470d1b26fe5bbe16007bb605db33d6616a0fc21f483f44080ae49701d2"],"manifest.webmanifest":[959,"5f80a7b420e6eddd0020caa28d9de125adce3fd1cec9bcbe6a19a0a2d22a5f0b"],"og.jpg":[236206,"c82b15b69a008da37b7fcda85aab144902cb02dcec09b34458a8158cae65bd78"],"three.js":[827478,"5bdae5d67826b7a73b1a46791e2fbf307783e00eb80b279b26dcc3c72da67319"]};
const STORE = 'terds-' + BUILD;
const START = ['index.html', 'app.js', 'three.js', 'core.wasm'];           // without these there is no page
const ROOT = new URL('./', self.location.href).pathname;                   // the folder the site lives in, usually "/"
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// What a stored answer keeps of the server's: its type, and for the page the policy it was sent with. A page served
// from the store must be held to the same Content-Security-Policy as one served by the Worker.
const KEEP = ['content-type', 'content-security-policy', 'cross-origin-opener-policy', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'etag', 'x-terds-release'];

/**
 * One file of this build from the network, kept only if it is the one the list names.
 * Asked for with "no-cache" first: the browser checks its own copy with the server, so an older release's copy is
 * never taken. If what comes back is not this build's file, it is asked for once more with "reload", past the
 * browser's cache altogether: a copy damaged on the way would otherwise be confirmed by the server for ever.
 */
async function fresh(path) {
  const [bytes, sha] = FILES[path];
  for (const mode of ['no-cache', 'reload']) {
    const res = await fetch(new Request(ROOT + path, { cache: mode }));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const body = await res.arrayBuffer();
    if (body.byteLength === bytes && hex(await crypto.subtle.digest('SHA-256', body)) === sha) {
      const headers = new Headers({ 'content-length': String(bytes) });
      for (const name of KEEP) { const value = res.headers.get(name); if (value) headers.set(name, value); }
      if (!headers.has('content-type')) headers.set('content-type', 'application/octet-stream');
      return new Response(body, { status: 200, headers });
    }
  }
  throw new Error(`${path}: not this build's file`);
}
/** The path of a request inside the site, or null if the request is not for one of this build's files. */
function pathOf(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ROOT)) return null;
  let path;
  try { path = decodeURIComponent(url.pathname.slice(ROOT.length)); } catch { return null; }
  if (path === '' || path.endsWith('/')) path += 'index.html';
  return Object.hasOwn(FILES, path) ? path : null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const store = await caches.open(STORE);
    await Promise.all(START.filter((path) => Object.hasOwn(FILES, path)).map(async (path) => store.put(ROOT + path, await fresh(path))));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('terds-') && name !== STORE) await caches.delete(name);
    await self.clients.claim();                                             // the page that registered this worker is served by it from now on
  })());
});

self.addEventListener('fetch', (event) => {
  const path = pathOf(event.request);
  if (!path) return;                                                        // not ours: the browser deals with it as usual
  event.respondWith((async () => {
    let store = null;
    try {
      store = await caches.open(STORE);
      const kept = await store.match(ROOT + path);
      if (kept) return kept;
    } catch (e) { store = null; }                                           // the device's storage is closed to us or full: the network still answers
    const res = await fresh(path);                                          // fails like a lost connection if it cannot be had: the page's loader tries again
    if (store) event.waitUntil(store.put(ROOT + path, res.clone()).catch(() => {}));
    return res;
  })());
});

// The page asks a waiting worker to take over (a new release), or asks what this worker is.
//   terds:update           the player tapped "switch": take over now. Other tabs load again at their next title.
//   terds:update-if-alone  a page that is still loading offers the switch: taken only if no other tab is open, so
//                          that a game running in another tab is never handed a different release mid-level
self.addEventListener('message', (event) => {
  if (event.data === 'terds:update') self.skipWaiting();
  if (event.data === 'terds:update-if-alone') {
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => { if (tabs.length <= 1) return self.skipWaiting(); }).catch(() => {}));
  }
  if (event.data === 'terds:build' && event.source) event.source.postMessage({ terds: BUILD });
});
