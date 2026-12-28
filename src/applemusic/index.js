// Apple Music source for Coda (PoC).
// Signs in through the Apple Music web session, then reads the personal
// library / playlists / saved albums / followed artists from the amp-api host.
// AM streams are FairPlay protected: this plugin does not expose an audio source.
//
// Session model (see PluginSDK/GUIDE.md §8): the host persists the credentials
// returned by webLogin in its own keychain and calls restoreSession on launch
// / account switch. We keep only a working copy in memory; the host copy wins.
//
// Note: every helper below is nested inside activate so it captures the `coda`
// facade. Top-level functions would resolve `coda` against an empty scope and
// throw "Can't find variable: coda".

var BASE = 'https://amp-api.music.apple.com';
var HOME = 'https://music.apple.com/';
var SESSION_SLOT = 'am-session-switch';

// 强制店面：留空 = 跟随登录账号所在地区；填 'cn' = 国区特供版，
// 目录（搜索/浏览/榜单/推荐/详情）一律按中国大陆店面取，与账号地区无关。
var FORCE_STOREFRONT = '';
var PLUGIN_VERSION = '5.6.3';

// ---- 繁简归一 ---------------------------------------------------------------
// AM 的中文曲目/艺人元数据常是繁体（台版、港版条目），网易云和咪咕是简体。
// 原来的 key 只做小写 + 去符号，繁简不同的标题 key 就不相等，relayScore
// 第一步 titleOk 直接 false、return -1，整条录音被当成「另一首歌」丢掉。
// 这里补一张繁→简单字表：搜索用的串和比对用的键都先过一遍简体。
var RELAY_T2S_SRC =
  '㑮㑯㑳㑶㒓㒺㓂㓄㓨㔋㕁㕑㕘㕥㖮㗲㗿㘉㘓㘔㘚㘭㛝㜄㜏㜐㜗㜢㜷㝛㝠㞞㟺㠀㠏㠣㠯㠶㡌㢗㢘㢝㤙㥦㥮㦎㦛㦞㨗㨪㨻㨿㩋㩗㩜㩦㩳㩵㪎㪚㪟㬉㬪㯤㯭㰙㱃㳒㴱㵗㵾㶆㷍㷿㸇㹽㺏㺜㻶㼝㽞㿖㿗㿜㿧䀉䀹䁪䁻䂎䃮䅐䅳䆉䈰䉑䉙䉬䉲䉶䊀䊭䊷䊺䋃䋔䋙䋚䋦䋹䋻䋼䋿䌈䌋䌖䌝䌟䌥䌰䍤䍦䍽䎙䎱䓣䕤䕳䖅䗅䗬䗿䘏䘑䘚䙔䙡䙱䚩䛄䛐䛡䛳䜀䜖䝔䝭䝻䝼䞈䞋䞓䟃䟆䟐䠀䠆䠱䠶䡐䡩䡵䢨䤤䥄䥇䥑䥕䥗䥥䥩䥯䥱䦘䦛䦟䦯䦳䧢䪊䪏䪗䪘䪴䪾䫀䫂䫟䫴䫶䫻䫾䬃䬓䬘䬝䬞䬧䭀䭃' +
  '䭑䭔䭾䭿䮄䮝䮞䮠䮫䮰䮳䮾䯀䯤䰟䰾䱀䱁䱙䱧䱬䱰䱷䱸䱽䲁䲅䲖䲘䲰䳘䳜䳢䳤䳧䳫䴉䴋䴬䴱䴴䴽䵳䵴䶊䶕䶲丟丣並乗乹乾亁亂亙亝亞亱亷亾佇佈佔併來侖侶侷俁係俓俔俠俥俬俻倀倆倈倉個倐們倖倣倫倲倸偉偑側偵偽傌傑傖傘備傚傢傭傯傳傴債傷傾僂僅僉僊働僑僕僞僤僥僨僱價儀儁儂億儈儉儌儎儐儔儕儘償儣優儭儲儷儸儺儻儼兇兌兎兒兗兠內兩冄冊冐冑冪冺凈凍凙凜凢凱凴別刦刧刪刼剄則剉剋剎剏剗剙剛剝剮剳剴創剷剹剾劃劄劇劉劊劌劍劏劑劒劚効勁勅' +
  '勌勑動務勛勝勞勢勣勦勩勱勳勵勸勻匟匭匯匱匲匳區協卹卻卽厀厙厠厤厭厰厲厴參叄叢吒吚吳吶呂呌呪咊咼員哯哶唄唓唕唘唚唸啎問啑啓啗啞啟啢啣喎喚喪喫喬單喲嗁嗆嗇嗊嗎嗚嗩嗰嗶嗹嘆嘍嘑嘓嘔嘖嘗嘜嘠嘩嘪嘮嘯嘰嘳嘵嘷嘸嘺嘽噁噅噉噓噚噝噞噠噥噦噯噲噴噸噹嚀嚇嚌嚐嚕嚙嚛嚥嚦嚧嚨嚮嚲嚳嚴嚶嚽囀囁囂囃囅囈囉囌囑囒囓囙囪圅圇國圍園圓圖團圞坿垜垻埡埨埬埰執堅堊堖堚堝堯報場塊塋塏塒塗塚塟塢塤塲塵塸塹塿墊墖墜墠墮墰墲墳墶墻墾壇壈壋' +
  '壎壓壗壘壙壚壜壞壟壠壢壣壩壪壯壺壻壼壽夘夠夢夥夾奐奧奩奪奬奮奼妝妬妳妷姉姍姙姦姪姸娙娛婁婡婣婦婬婭媈媍媧媯媰媼媽媿嫋嫗嫰嫵嫺嫻嫿嬀嬃嬇嬈嬋嬌嬙嬝嬡嬣嬤嬦嬪嬭嬰嬸嬻嬾孃孄孆孇孋孌孎孫學孻孼孾孿宂宮寀寃寑寠寢實寧審寫寬寳寵寶尅將專尋對導尒尙尟尠尷屆屍屓屛屜屢層屨屩屬屭岅岡峝峯峴島峽崍崑崗崙崢崬嵐嵗嵼嵽嵾嶁嶃嶄嶇嶈嶔嶗嶘嶠嶢嶧嶨嶮嶸嶹嶺嶼嶽巊巋巒巔巖巗巘巠巰巵巹帀帋帥師帬帳帶幀幃幇幑幓幗幘幙幚幝幟幣幩幫' +
  '幬幹幾庫庻庽廁廂廄廈廎廐廕廚廝廞廟廠廡廢廣廧廩廬廳廵廹廻弒弔弳張強彃彄彆彈彌彎彔彙彞彠彥彫彲彿徃後徑從徠徧復徵徹徿怱怳恆恠恡恥悅悞悤悵悶悽惏惡惥惱惲惷惻愛愜愨愴愷愻愽愾慄態慍慘慙慚慟慣慤慪慫慮慳慴慶慺慼慽慾憂憇憊憍憐憑憒憖憚憢憤憫憮憲憶憸憹懀懇應懌懍懎懞懟懣懤懧懨懲懶懷懸懺懼懾戀戇戔戞戧戩戰戱戲戶戹扞抝拋拚挩挱挵挾捄捨捫捱捲掃掄掆掗掙掚掛採掽揀揑揚換揫揮揯揷揹搆搇搉損搖搗搤搥搨搯搵搶搾摃摋摐摑摜摟' +
  '摯摳摶摺摻撈撊撏撐撓撝撟撡撣撥撦撧撫撲撳撻撾撿擁擄擇擊擋擓擔擕據擟擠擣擥擧擫擬擯擰擱擲擴擷擺擻擼擽擾攄攆攋攏攔攖攙攛攜攝攢攣攤攩攪攬攷敂敍敎敓敗敘敵數敺斂斃斅斆斕斬斷斸於旂旣旤旹旾昇昬時晉晛晝暈暉暐暘暢暫暱曄曆曇曉曊曏曖曠曡曥曨曬書會朞朢朥朧朮朶東杴枱枴柵柺査栁栞栢栰桒桮桱桺桿梔梖梘梜條梟梲棄棊棖棗棟棡棧棲棶椏椗椲椶椷椾楇楊楓楥楨業極榘榦榪榮榲榿構槍槓槕槤槧槨槫槮槳槶槼樁樂樅樑樓標樞樠樢樣樤樧樫樳' +
  '樸樹樺樿橈橋橜機橢橫橯檁檉檔檜檟檢檣檭檮檯檳檵檸檻櫃櫅櫈櫍櫓櫚櫛櫝櫞櫟櫠櫥櫧櫨櫪櫫櫬櫱櫳櫸櫻欄欅欇權欍欏欐欑欒欓欖欘欝欞欵欽歎歐歛歟歡歲歴歷歸歿殀殘殞殢殤殨殫殭殮殯殰殲殺殻殼毀毆毊毧毬毿氂氈氊氌氣氫氬氭氳氷氾汎汙汚決沒沖況泝洩洶浹浿涇涖涗涼淒淚淛淥淨淩淪淵淶淺渖渙減渢渦測渾湊湋湞湧湯湼溈準溝溡溫溮溳溼滄滅滌滎滙滛滬滯滲滷滸滻滾滿漁漊漍漚漢漣漬漲漵漸漿潁潄潑潔潕潙潚潛潣潤潯潰潷潿澀澁澅澆澇澐澗澠澤澦' +
  '澩澫澬澮澱澾濁濃濄濆濇濕濘濚濛濜濟濤濧濫濰濱濶濺濼濾濿瀂瀃瀅瀆瀇瀉瀋瀏瀕瀘瀝瀟瀠瀦瀧瀨瀰瀲瀾灃灄灋灍灑灒灕灘灙灝灠灡灣灤灧灩災為烏烖烴無煇煉煑煒煗煙煢煥煩煬煱熂熅熈熉熌熒熓熗熚熡熰熱熲熾燀燁燄燈燉燒燖燙燜營燦燬燭燴燶燻燼燾爃爄爇爍爐爖爗爛爥爧爭爲爺爾牀牆牋牎牐牓牕牘牠牴牽犖犛犞犢犧狀狥狹狽猂猌猙猨猶猻獁獃獄獅獊獎獘獧獨獩獪獫獮獰獱獲獵獷獸獺獻獼玀玁玅珼現琖琱琺琿瑇瑋瑒瑣瑤瑩瑪瑯瑲瑻瑽璉璊璕璗璝璡璢' +
  '璣璦璫璯環璵璸璼璽璾璿瓄瓅瓊瓏瓔瓕瓚瓛甌甎甕甖甞產産甦甯畂畆畝畢畧畫畮異畱畵當畼疇疊疎疘疿痐痙痠痮痲痺痾瘂瘉瘋瘍瘓瘖瘞瘡瘧瘮瘱瘲瘺瘻療癄癅癆癇癈癉癐癒癘癟癡癢癤癥癧癩癬癭癮癰癱癲發皁皐皚皜皟皰皷皸皺盃盇盌盜盞盡監盤盧盨盪眎眝眞眡眥眾睍睏睜睞睠睪瞇瞖瞘瞜瞞瞤瞭瞶瞼矁矇矉矑矓矙矚矯矽砲硃硜硤硨硯碕碙碩碪碭碸確碼碽磑磚磟磠磣磧磯磽磾礄礆礎礐礒礙礦礪礫礬礮礱祕祘祿禍禎禕禡禦禪禮禰禱禿秈秊秌秖稅稈稉稏稜稟稬' +
  '稭種稱稾穀穇穌積穎穠穡穢穤穨穩穫穭穽窓窩窪窮窯窰窵窶窺窻竄竅竇竈竊竚竝竢竪竱競筆筍筞筧筩筯筴箇箋箏箒箠節範築篋篔篘篛篠篢篤篩篳篸簀簂簍簑簒簞簡簢簣簫簮簷簹簽簾籃籅籋籌籐籔籙籛籜籟籠籤籩籪籬籮籲粃粧粵糉糝糞糧糰糲糴糶糹糺糾紀紂紃約紅紆紇紈紉紋納紐紓純紕紖紗紘紙級紛紜紝紞紟紡紥紬紮細紱紲紳紵紹紺紼紿絀絁終絃組絅絆絍絎絏結絕絙絛絝絞絡絢絥給絧絨絪絰統絲絳絶絹絺綀綁綃綄綆綇綈綉綋綌綎綏綐綑經綖綜綝綞綟綠綡' +
  '綢綣綧綪綫綬維綯綰綱網綳綴綵綸綹綺綻綽綾綿緄緇緊緋緍緐緑緒緓緔緗緘緙線緜緝緞緟締緡緣緤緥緦編緩緬緮緯緰緱緲練緶緷緸緹緻緼縈縉縊縋縍縎縐縑縕縗縛縝縞縟縣縧縫縬縭縮縯縰縱縲縳縴縵縶縷縸縹縺總績繂繃繅繆繈繏繐繒繓織繕繖繙繚繞繟繡繢繦繨繩繪繫繬繭繮繯繰繳繶繷繸繹繻繼繽繾繿纁纆纇纈纊續纍纏纓纔纕纖纗纘纚纜缐缽罃罇罈罋罌罎罰罵罷罸羅羆羈羋羗羢羣羥羨義羵羶翄習翫翬翶翹翽耡耬耮聖聞聯聰聲聳聵聶職聹聻聽聾肅肎肐肧胷' +
  '脃脅脇脈脗脛脣脥脩脫脹腁腎腖腡腦腪腫腳腸膃膓膕膚膞膠膢膩膹膽膾膿臈臉臋臍臏臕臗臘臙臚臝臟臠臢臥臨臯臺與興舉舊舖舘舩艙艢艣艤艦艪艫艱艷芲芻茘茲荊荳莊莖莢莧菕菫華菴菸萇萊萬萲萴萵葉葒葝葠葤葦葯葷蒍蒐蒓蒔蒕蒞蒭蒼蓀蓆蓋蓡蓧蓮蓯蓴蓽蔄蔔蔕蔘蔞蔣蔥蔦蔭蔯蔿蕁蕆蕎蕒蕓蕕蕘蕚蕝蕢蕩蕪蕭蕳蕷蕽蕿薀薆薈薊薌薑薔薘薟薦薩薳薴薵薹薺藍藎藝藥藪藭藴藶藷藹藺藼蘀蘄蘆蘇蘊蘋蘐蘓蘚蘞蘟蘢蘤蘭蘺蘿虆虉處虛虜號虧虯蚘蛕蛺蛻蜆蜋蜖蜨' +
  '蝀蝕蝟蝦蝨蝯蝱蝸螄螎螞螡螢螮螻螿蟁蟂蟄蟇蟈蟎蟘蟜蟣蟬蟯蟲蟳蟶蟻蠀蠁蠅蠆蠍蠏蠐蠑蠒蠔蠙蠟蠣蠦蠨蠭蠱蠶蠻蠾衂衆衇衊術衕衚衛衝衞衺袞袟袵裊裌裏補裝裠裡製複褌褘褭褲褳褸褻襀襃襇襉襍襏襓襖襗襘襝襠襤襪襬襯襰襲襴襵覇覈覊見覎規覓覔視覘覛覡覥覦覩親覬覯覲覷覹覺覼覽覿觀觝觴觶觸訁訂訃計訊訌討訏訐訑訒訓訕訖託記訛訜訝訞訟訢訣訥訨訩訪設許訴訶診註証詀詁詆詊詎詐詑詒詓詔評詖詗詘詛詝詞詠詡詢詣試詩詪詫詬詭詮詰話該詳詵詶詷' +
  '詼詿誂誄誅誆誇誋誌認誑誒誕誖誘誚語誠誡誣誤誥誦誨說誫説誰課誳誴誶誷誹誺誼誾調諂諄談諉請諍諏諑諒諓論諗諛諜諝諞諟諡諢諣諤諥諦諧諫諭諮諯諰諱諲諳諴諶諷諸諺諼諾謀謁謂謄謅謆謉謊謌謎謏謐謔謖謗謙謚講謝謠謡謨謫謬謭謯謱謳謸謹謾譁譂譅譆證譊譌譎譏譑譓譔譖識譙譚譜譞譟譨譫譭譯議譴護譸譼譽譾讀讁讅變讋讌讎讐讒讓讕讖讚讜讞讬谘豈豎豐豓豔豬豵豶貍貓貗貙貛貝貞貟負財貢貧貨販貪貫責貯貰貲貳貴貶買貸貺費貼貽貿賀賁賂賃賄賅資' +
  '賈賉賊賑賒賓賕賙賚賛賜賝賞賟賠賡賢賣賤賦賧質賫賬賭賰賴賵賷賺賻購賽賾贃贄贅贇贈贉贊贋贍贏贐贑贓贔贖贗贚贛贜赬趂趕趙趨趲跡跥踁踐踫踰踴蹌蹏蹔蹕蹟蹠蹣蹤蹧蹳蹵蹺蹻躂躉躊躋躍躎躑躒躓躕躘躚躝躡躥躦躪躭躳躶軀軉車軋軌軍軏軑軒軔軕軗軛軜軝軟軤軨軫軬軲軷軸軹軺軻軼軾軿較輄輅輇輈載輊輋輒輓輔輕輖輗輙輛輜輝輞輟輢輥輦輨輩輪輬輭輮輯輳輶輷輸輻輼輾輿轀轂轄轅轆轇轉轊轍轎轐轔轗轟轠轡轢轣轤辠辢辤辦辭辮辯農辳迴迻逈逕這連' +
  '逥逩逬週進遉遊運過達違遙遜遞遠遡適遯遱遲遶遷選遺遼邁還邇邊邏邐郟郵鄆鄉鄒鄔鄖鄟鄧鄩鄭鄰鄲鄳鄴鄶鄺酇酈酖酧醃醆醕醖醜醞醟醣醫醬醯醱醲醶醻醼釀釁釃釅釋釐釒釓釔釕釗釘釙釚針釟釣釤釦釧釨釩釬釲釳釴釵釷釹釺釾釿鈀鈁鈃鈄鈅鈆鈇鈈鈉鈋鈍鈎鈐鈑鈒鈔鈕鈖鈗鈛鈞鈠鈡鈣鈥鈦鈧鈮鈯鈰鈲鈳鈴鈷鈸鈹鈺鈽鈾鈿鉀鉁鉄鉅鉆鉈鉉鉊鉋鉍鉑鉔鉕鉗鉚鉛鉝鉞鉠鉢鉤鉥鉦鉧鉨鉬鉭鉮鉲鉳鉶鉷鉸鉺鉻鉽鉾鉿銀銁銂銃銅銈銊銍銏銑銓銖銘銚銛銜銠銣銥銦銨銩' +
  '銪銫銬銱銲銳銶銷銹銻銼鋁鋂鋃鋅鋇鋉鋌鋏鋐鋒鋗鋙鋝鋟鋠鋣鋤鋥鋦鋨鋩鋪鋭鋮鋯鋰鋱鋶鋸鋹鋼錀錁錂錄錆錇錈錏錐錒錕錘錙錚錛錜錝錞錟錠錡錢錤錥錦錨錩錫錮錯録錳錶錸錼錽鍀鍁鍃鍄鍅鍆鍇鍈鍉鍊鍋鍍鍒鍔鍘鍚鍛鍠鍤鍥鍩鍫鍬鍭鍮鍰鍳鍵鍶鍺鍼鍾鎂鎄鎇鎈鎊鎌鎍鎓鎔鎖鎗鎘鎙鎚鎛鎝鎞鎡鎢鎣鎦鎧鎩鎪鎬鎭鎮鎯鎰鎲鎳鎵鎶鎷鎸鎻鎿鏃鏆鏇鏈鏉鏌鏍鏏鏐鏑鏗鏘鏚鏜鏝鏞鏟鏡鏢鏤鏥鏦鏨鏰鏵鏷鏹鏺鏻鏽鏾鐃鐄鐇鐈鐋鐍鐎鐏鐐鐒鐓鐔鐘鐙鐝鐠鐥鐦鐧鐨鐩鐪' +
  '鐫鐮鐯鐲鐳鐵鐶鐸鐺鐼鐽鐿鑀鑄鑈鑉鑊鑌鑑鑒鑔鑕鑚鑛鑞鑠鑣鑤鑥鑪鑭鑰鑱鑲鑴鑵鑷鑹鑼鑽鑾鑿钁钂钜锺镟長門閂閃閆閈閉開閌閍閎閏閐閑閒間閔閗閘閙閝閞閡閣閤閥閧閨閩閫閬閭閱閲閵閶閹閻閼閽閾閿闃闆闇闈闉闊闋闌闍闐闑闒闓闔闕闖闚關闞闠闡闢闤闥阨阬陗陘陜陝陞陣陰陳陸陻陽陿隂隄隉隊階隑隕隖際隣隤隨險隮隯隱隴隷隸隻雋雖雙雛雜雞離難雲電霑霢霣霧霼霽靂靄靆靈靉靚靜靝靦靧靨靭靱鞀鞏鞝鞦鞵鞽鞾韁韃韆韈韉韋韌韍韓韙韚韛韜韝韞韠韤' +
  '韮韻響頁頂頃項順頇須頊頌頍頎頏預頑頒頓頔頗領頜頟頠頡頤頦頫頭頮頰頲頴頵頷頸頹頻頼頽顂顃顅顆顇顋題額顎顏顒顓顔顗願顙顛類顢顣顥顦顧顫顬顯顰顱顳顴風颭颮颯颰颱颳颶颷颸颺颻颼颾飀飃飄飆飈飋飛飜飠飢飣飤飥飦飩飪飫飭飯飱飲飴飵飶飼飽飾飿餁餃餄餅餈餉養餌餎餏餑餒餓餔餕餖餗餘餚餛餜餞餡餦餧館餪餫餬餭餱餳餵餶餷餸餹餺餻餼餽餾餿饁饃饅饈饉饊饋饌饍饑饒饗饘饜饝饞饟饠饢馀馬馭馮馯馱馳馴馹馼駁駃駈駉駊駎駐駑駒駓駔駕駘駙駚' +
  '駛駝駞駟駡駢駤駧駩駪駫駭駰駱駶駸駻駼駿騁騂騃騄騅騉騊騌騍騎騏騐騑騔騖騙騚騜騝騞騟騠騣騤騧騪騫騭騮騰騱騴騵騶騷騸騻騼騾驀驁驂驃驄驅驊驋驌驍驎驏驓驕驗驘驙驚驛驟驢驤驥驦驨驪驫骯骽骾髈髏髒體髕髖髥髮鬀鬆鬉鬍鬖鬚鬠鬢鬥鬦鬧鬨鬩鬪鬮鬰鬱鬹魎魘魚魛魟魢魥魦魨魯魴魵魷魺魽鮀鮁鮃鮄鮅鮆鮈鮊鮋鮍鮎鮐鮑鮒鮓鮚鮜鮝鮞鮟鮠鮡鮣鮤鮦鮪鮫鮭鮮鮯鮰鮳鮵鮶鮸鮺鮿鯀鯁鯄鯆鯇鯉鯊鯒鯔鯕鯖鯗鯛鯝鯞鯡鯢鯤鯧鯨鯪鯫鯬鯰鯱鯴鯶鯷鯻鯽鯾鯿鰁鰂' +
  '鰃鰆鰈鰉鰊鰋鰌鰍鰏鰐鰑鰒鰓鰕鰛鰜鰟鰠鰣鰤鰥鰦鰧鰨鰩鰫鰭鰮鰱鰲鰳鰵鰶鰷鰹鰺鰻鰼鰽鰾鱀鱂鱄鱅鱆鱇鱈鱉鱊鱒鱔鱖鱗鱘鱚鱝鱟鱠鱢鱣鱤鱧鱨鱭鱮鱯鱲鱷鱸鱺鳥鳧鳩鳬鳲鳳鳴鳶鳷鳼鳽鳾鴀鴃鴅鴆鴇鴈鴉鴐鴒鴔鴕鴗鴛鴜鴝鴞鴟鴣鴥鴦鴨鴮鴯鴰鴲鴳鴴鴷鴻鴽鴿鵁鵂鵃鵊鵏鵐鵑鵒鵓鵚鵜鵝鵞鵟鵠鵡鵧鵩鵪鵫鵬鵮鵯鵰鵲鵶鵷鵾鶄鶇鶉鶊鶌鶒鶓鶖鶗鶘鶚鶠鶡鶥鶦鶩鶪鶬鶭鶯鶰鶱鶲鶴鶹鶺鶻鶼鶿鷀鷁鷂鷄鷅鷈鷉鷊鷐鷓鷔鷖鷗鷙鷚鷟鷣鷤鷥鷦鷨鷩鷫鷭鷯鷰鷲鷳鷴鷷' +
  '鷸鷹鷺鷽鷿鸂鸇鸊鸋鸌鸎鸏鸑鸕鸗鸘鸚鸛鸝鸞鹵鹹鹺鹻鹼鹽麗麥麨麩麪麫麬麯麲麳麴麵麷麹麺麼麽黃黌點黨黲黴黶黷黽黿鼂鼃鼇鼈鼉鼕鼴齊齋齎齏齒齔齕齗齘齙齜齟齠齡齣齦齧齩齪齬齭齮齯齰齲齴齶齷齼齾龍龎龐龑龓龔龕龜龭龯鿁鿐鿓';
var RELAY_T2S_DST =
  '𫝈㑔㑇㐹𠉂罔寇𪠟刾𪟎却厨参以𪠵𠵾𪡛𠰱𪢌𫬐㘎坳𫝦㚯㛣𫝧𡞋𡞱𡝠宿冥𪨊𪩇岛㟆𫵷以帆帽𪪑廉𢋈恩惬㤘𢛯𢗓𪫷捷晃𪮃据𪮋携㨫携㧐擜𪯋散敦暖叠𣘐橹𣗙饮法深𣳆𪷍𫞛𤆢𤈷𤎺𫞣𤠋𪺻𪼋碗留𪽮𤻊瘪𤽯𥁢𥅴𥇢䀥𥎝鿎𫀨𫀬𫁂筲𫁲𥬀𫂈𥮜𫁷糊𥺅䌶𫄚𫄜𫄞䌺䌻𫄩䌿䌾𫄮𦈓𦈖𦈘𦈜𦈟𦈞𦈠𦈙𫅅䍠𦍠𫅭䎬𬜯𫟕𦰴𫟑𫊪蜂𧉞恤脉卒𫋲䙌𧜭𫌯𫍠词话𫍫䜧𫟢獾𫎧𧹕䞍𧹑𫎪𫎭𫎺𫎳𫎱蹚𫏃𨅛射𫟤𫟥𫟦𨑹𫟺𫠀䦂鿏𬭯𫔋镰𨱖𫔆䥾𨸄䦶䦷𫔵𨷿𨸟𫖅𩏼𩐀𩏿𫖫𫖬𫖱𫖰𫖲𩖗𫖺𫗇𫠈飒𫗊𩙮𩙯𩙧𫗟𩠇𩠈' +
  '𫗱𫗰驮𩧭𫠊𩧰𩨁𩧿𩨇𫘮𩨏𩧪䯅𩩈魂鲃𫚐𫚏𩾈𫚠𩾊𩾋䲣𫠑䲝鳚𫚜𩾂鳤𪉂鹅𫛬𫛰𫛮𫛺𫛼鹮𫜅𪎈𫜒𪎋𫜔𪑅𫜙衄𫜨𫜳丢卯并乘干干干乱亘斋亚夜廉亡伫布占并来仑侣局俣系𠇹伣侠伡私备伥俩俫仓个倏们幸仿伦㑈睬伟㐽侧侦伪㐷杰伧伞备效家佣偬传伛债伤倾偻仅佥仙动侨仆伪𫢸侥偾雇价仪俊侬亿侩俭侥傤傧俦侪尽偿𠆲优𠋆储俪㑩傩傥俨凶兑兔儿兖兜内两冉册冒胄幂泯净冻𪞝凛凡凯凭别劫劫删劫刭则锉克刹创刬创刚剥剐札剀创铲戮𠛅划札剧刘刽刿剑㓥剂剑㔉效劲敕' +
  '倦𠡠动务勋胜劳势𪟝剿勚劢勋励劝匀炕匦汇匮奁奁区协恤却即膝厍厕历厌厂厉厣参叁丛咤咿吴呐吕叫咒和呙员𠯟咩呗𪠳唣启吣念忤问喋启啖哑启唡衔㖞唤丧吃乔单哟啼呛啬唝吗呜唢𠮶哔𪡏叹喽呼啯呕啧尝唛嘎哗𪡃唠啸叽𪡞哓嗥呒𪡀啴恶𠯠啖嘘㖊咝𪡋哒哝哕嗳哙喷吨当咛吓哜尝噜啮𪠸咽呖𠰷咙向亸喾严嘤𪢕啭嗫嚣𠱞冁呓啰苏嘱𪢠啮因囱函囵国围园圆图团𪢮附垛坝垭𫭢𪣆采执坚垩垴𪣒埚尧报场块茔垲埘涂冢葬坞埙场尘𫭟堑𪣻垫塔坠𫮃堕坛𪢸坟垯墙垦坛𡒄垱' +
  '埙压𡋤垒圹垆坛坏垄垅坜𪤚坝塆壮壶婿壸寿卯够梦伙夹奂奥奁夺奖奋姹妆妒你侄姊姗妊奸侄妍𫰛娱娄𫝫姻妇淫娅𫝨妇娲妫㛀媪妈愧袅妪嫩妩娴娴婳妫媭𫝬娆婵娇嫱袅嫒𪥰嬷𫝩嫔奶婴婶𪥿懒娘𫝮𫝭𪥫㛤娈𡠟孙学𡥧孽𪧀孪冗宫采冤寝𪧘寝实宁审写宽宝宠宝克将专寻对导尔尚鲜鲜尴届尸屃屏屉屡层屦𪨗属屃坂冈峒峰岘岛峡崃昆岗仑峥岽岚岁𡶴𫶇㟥嵝崭崭岖𡺃嵚崂𡺄峤峣峄峃崄嵘𫝵岭屿岳𪩎岿峦巅岩𪨷𪩘𢀖巯卮卺匝纸帅师裙帐带帧帏帮徽㡎帼帻幕帮𪩷帜币𪩸帮' +
  '帱干几库庶寓厕厢厩厦庼厩荫厨厮𫷷庙厂庑废广𪪞廪庐厅巡迫回弑吊弪张强𪪼𫸩别弹弥弯录汇彝彟彦雕彨佛往后径从徕遍复征彻𪫌匆恍恒怪吝耻悦悮匆怅闷凄婪恶恿恼恽蠢恻爱惬悫怆恺𢙏博忾栗态愠惨惭惭恸惯悫怄怂虑悭慑庆㥪戚戚欲忧憩惫㤭怜凭愦慭惮𢙒愤悯怃宪忆𪫺𢙐𢙓恳应怿懔𢠁蒙怼懑㤽㤖恹惩懒怀悬忏惧慑恋戆戋戛戗戬战戯戏户厄捍拗抛拼捝挲弄挟救舍扪挨卷扫抡㧏挜挣𪭵挂采碰拣捏扬换揪挥搄插背构揿榷损摇捣扼捶拓掏揾抢榨扛𢫬𪭢掴掼搂' +
  '挚抠抟折掺捞𪭾挦撑挠㧑挢操掸拨扯𪮖抚扑揿挞挝捡拥掳择击挡㧟担携据𪭧挤捣㧛举𢬍拟摈拧搁掷扩撷摆擞撸㧰扰摅撵𪮶拢拦撄搀撺携摄攒挛摊挡搅揽考叩叙教敚败叙敌数驱敛毙𢽾敩斓斩断𣃁于旗既祸时春升昏时晋𬀪昼晕晖𬀩旸畅暂昵晔历昙晓𪰶向暧旷叠𣆐昽晒书会期望𦛨胧术朵东锨台拐栅拐查柳刊柏筏桑杯𣐕柳杆栀𪱷枧𬂩条枭棁弃棋枨枣栋㭎栈栖梾桠碇㭏棕缄笺𣒌杨枫楦桢业极矩干杩荣榅桤构枪杠桌梿椠椁𣏢椮桨椢椝桩乐枞梁楼标枢𣗊㭤样𣔌榝㭴桪' +
  '朴树桦椫桡桥橛机椭横𣓿檩柽档桧槚检樯𣘴梼台槟𪲛柠槛柜𪲎凳𬃊橹榈栉椟橼栎𪲮橱槠栌枥橥榇蘖栊榉樱栏榉𪳍权𣐤椤𪲔𪴙栾𣗋榄𣚚郁棂款钦叹欧敛欤欢岁历历归殁夭残殒𣨼殇㱮殚僵殓殡㱩歼杀壳壳毁殴𪵑绒球毵牦毡毡氇气氢氩𣱝氲冰泛泛污污决没冲况溯泄汹浃𬇙泾莅涚凉凄泪浙渌净凌沦渊涞浅沈涣减沨涡测浑凑𣲗浈涌汤涅沩准沟𪶄温浉涢湿沧灭涤荥汇淫沪滞渗卤浒浐滚满渔溇𬇹沤汉涟渍涨溆渐浆颍漱泼洁𣲘沩㴋潜𫞗润浔溃滗涠涩涩𣶩浇涝沄涧渑泽滪' +
  '泶𬇕𫞚浍淀㳠浊浓㳡𣸣涩湿泞溁蒙浕济涛㳔滥潍滨阔溅泺滤𪵱澛𣽷滢渎㲿泻沈浏濒泸沥潇潆潴泷濑弥潋澜沣滠法𫞝洒𪷽漓滩𣺼灏漤㳕湾滦滟滟灾为乌灾烃无𪸩炼煮炜暖烟茕焕烦炀㶽𪸕煴熙𤈶𤇄荧𤆡炝𤇹𤋏𬉼热颎炽𬊤烨焰灯炖烧𬊈烫焖营灿毁烛烩㶶熏烬焘𫞡𤇃𦶟烁炉𤇭烨烂𪹳𫞠争为爷尔床墙笺窗闸榜窗牍它抵牵荦牦𪺭犊牺状徇狭狈悍𪺽狰猿犹狲犸呆狱狮𪺷奖毙狷独𤞃狯猃狝狞㺍获猎犷兽獭献猕猡𤞤妙𫞥现盏雕珐珲玳玮玚琐瑶莹玛琅玱𪻲𪻐琏𫞩𬍤𬍡𪻺琎瑠' +
  '玑瑷珰㻅环玙瑸𫞨玺𫞦璇𪻨𬍛琼珑璎𤦀瓒𤩽瓯砖瓮罂尝产产苏宁亩亩亩毕略画亩异留画当𪽈畴叠疏肛痱蛔痉酸𪽪痳痹疴痖愈疯疡痪喑瘗疮疟瘆𪽷疭瘘瘘疗憔瘤痨痫废瘅𤶊愈疠瘪痴痒疖症疬癞癣瘿瘾痈瘫癫发皂皋皑皓𤾀疱鼓皲皱杯盍碗盗盏尽监盘卢𪾔荡视𪾣真视眦众𪾢困睁睐眷睾眯翳眍䁖瞒𥆧了瞆睑瞅蒙𪾸𪾦眬瞰瞩矫硅炮朱硁硖砗砚埼𥐻硕砧砀砜确码䂵硙砖碌硵碜碛矶硗䃅硚硷础𬒈𥐟碍矿砺砾矾𪿫砻秘算禄祸祯祎祃御禅礼祢祷秃籼年秋只税秆粳䅉棱禀糯' +
  '秸种称稿谷䅟稣积颖秾穑秽糯颓稳获穞阱窗窝洼穷窑窑窎窭窥窗窜窍窦灶窃𥩟并俟竖𫁟竞笔笋策笕筒箸䇲个笺筝帚棰节范筑箧筼𥬠箬筿𬕂笃筛筚𥮾箦𫂆篓蓑篡箪简𫂃篑箫簪檐筜签帘篮𥫣𥬞筹藤䉤箓篯箨籁笼签笾簖篱箩吁秕妆粤粽糁粪粮团粝籴粜纟𫄙纠纪纣𬘓约红纡纥纨纫纹纳纽纾纯纰纼纱纮纸级纷纭纴𬘘𫄛纺扎䌷扎细绂绁绅纻绍绀绋绐绌𫄟终弦组䌹绊𫟃绗绁结绝𫄠绦绔绞络绚𫄢给𫄡绒𬘡绖统丝绛绝绢𫄨𦈌绑绡𬘫绠𦈋绨绣𫟄绤𬘩绥䌼捆经𫄧综𬘭缍𫄫绿𫟅' +
  '绸绻𬘯𬘬线绶维绹绾纲网绷缀彩纶绺绮绽绰绫绵绲缁紧绯𦈏繁绿绪绬绱缃缄缂线绵缉缎𫟆缔缗缘𫄬褓缌编缓缅𫄭纬𦈕缑缈练缏𦈉𦈑缇致缊萦缙缢缒𫄰𦈔绉缣缊缞缚缜缟缛县绦缝𦈚缡缩𬙂𫄳纵缧䌸纤缦絷缕𫄲缥𦈐总绩𫄴绷缫缪𫄶𦈝𰬸缯𦈛织缮伞翻缭绕𦈎绣缋襁𫄤绳绘系𫄱茧缰缳缲缴𫄷𫄣䍁绎𦈡继缤缱䍀𫄸𬙊颣缬纩续累缠缨才𬙋纤𫄹缵𫄥缆线钵䓨樽坛瓮罂坛罚骂罢罚罗罴羁芈羌绒群羟羡义𫅗膻翅习玩翚翱翘翙锄耧耢圣闻联聪声耸聩聂职聍𫆏听聋肃肯胳胚胸' +
  '脆胁胁脉吻胫唇𣍰修脱胀胼肾胨脶脑𣍯肿脚肠腽肠腘肤䏝胶𦝼腻𪱥胆脍脓腊脸臀脐膑膘𣎑腊胭胪裸脏脔臜卧临皋台与兴举旧铺馆船舱樯𫇛舣舰橹舻艰艳花刍荔兹荆豆庄茎荚苋𰰨堇华庵烟苌莱万萱荝莴叶荭𫈎参荮苇药荤𫇭搜莼莳蒀莅𫇴苍荪席盖参𦰏莲苁莼荜𬜬卜蒂参蒌蒋葱茑荫𫈟𫇭荨蒇荞荬芸莸荛萼𫈵蒉荡芜萧𫈉蓣𫇽萱蕰𫉁荟蓟芗姜蔷荙莶荐萨䓕苧䓓苔荠蓝荩艺药薮䓖蕴苈𫉄蔼蔺萱萚蕲芦苏蕴苹萱苏藓蔹𦻕茏花兰蓠萝蔂𬟁处虚虏号亏虬蛔蛔蛱蜕蚬螂蛔蝶' +
  '𬟽蚀猬虾虱猿虻蜗蛳融蚂蚊萤䗖蝼螀蚊𫋇蛰蟆蝈螨𫋌𫊸虮蝉蛲虫𫊻蛏蚁𧏗蚃蝇虿蝎蟹蛴蝾茧蚝𧏖蜡蛎𫊮蟏蜂蛊蚕蛮𧑏衄众脉蔑术同胡卫冲卫邪衮帙衽袅袷里补装裙里制复裈袆袅裤裢褛亵𫌀褒裥裥杂袯𫋹袄𫋷𫋻裣裆褴袜摆衬𧝝袭襕𫌇霸核羁见觃规觅觅视觇𫌪觋觍觎睹亲觊觏觐觑𫌭觉𫌨览觌观抵觞觯触讠订讣计讯讧讨𬣙讦𫍙讱训讪讫托记讹𫍛讶𫍚讼䜣诀讷𫟞讻访设许诉诃诊注证𧮪诂诋𫟟讵诈𫍡诒𫍜诏评诐诇诎诅𬣞词咏诩询诣试诗𬣳诧诟诡诠诘话该详诜酬𫍣' +
  '诙诖𫍥诔诛诓夸𫍪志认诳诶诞悖诱诮语诚诫诬误诰诵诲说𫍨说谁课𫍮𫟡谇𫍬诽𫍧谊訚调谄谆谈诿请诤诹诼谅𬣡论谂谀谍谞谝𬤊谥诨𫍩谔𫍳谛谐谏谕咨𫍱𫍰讳𬤇谙𫍯谌讽诸谚谖诺谋谒谓誊诌𫍸𫍷谎歌谜𫍲谧谑谡谤谦谥讲谢谣谣谟谪谬谫𫍹𫍴讴𫍵谨谩哗𫟠𰶎𫍻证𫍢讹谲讥𫍤𬤝撰谮识谯谭谱𫍽噪𫍦谵毁译议谴护诪䛓誉谫读谪谉变詟䜩雠雠谗让谰谶赞谠谳托咨岂竖丰艳艳猪𫎆豮狸猫𫎌䝙獾贝贞贠负财贡贫货贩贪贯责贮贳赀贰贵贬买贷贶费贴贻贸贺贲赂赁贿赅资' +
  '贾恤贼赈赊宾赇赒赉赞赐𫎩赏𧹖赔赓贤卖贱赋赕质赍账赌䞐赖赗赍赚赙购赛赜𧹗贽赘赟赠𫎫赞赝赡赢赆𫎬赃赑赎赝𫎦赣赃赪趁赶赵趋趱迹跺胫践碰逾踊跄蹄𫏐跸迹跖蹒踪糟𫏆蹴跷𫏋跶趸踌跻跃䟢踯跞踬蹰𨀁跹𨅬蹑蹿躜躏耽躬裸躯𨉗车轧轨军𫐄轪轩轫𫐅𨐅轭𫐇𬨂软轷𫐉轸𫐊轱𫐈轴轵轺轲轶轼𫐌较𨐈辂辁辀载轾𪨶辄挽辅轻𫐏𫐐辄辆辎辉辋辍𫐎辊辇𫐑辈轮辌软𫐓辑辏𬨎𫐒输辐辒辗舆辒毂辖辕辘𫐖转𫐕辙轿𫐗辚𫐘轰𫐙辔轹𫐆轳罪辣辞办辞辫辩农农回移迥迳这连' +
  '回奔迸周进侦游运过达违遥逊递远溯适遁𫐷迟绕迁选遗辽迈还迩边逻逦郏邮郓乡邹邬郧𫑘邓𬩽郑邻郸𫑡邺郐邝酂郦鸩酬腌盏醇酝丑酝蒏糖医酱酰酦𬪩𫑷酬宴酿衅酾酽释厘钅钆钇钌钊钉钋𫟲针𫓥钓钐扣钏𫓦钒焊𫟳𨰿𬬩钗钍钕钎䥺𬬱钯钫钘钭钥𫓪𫓧钚钠𨱂钝钩钤钣钑钞钮𫟴𫟵𫓨钧𨱁钟钙钬钛钪铌𨱄铈𨱃钶铃钴钹铍钰钚铀钿钾𨱅铁巨钻铊铉𬬿铇铋铂𫓬钷钳铆铅𫟷钺𫓭钵钩𬬸钲𬭁鿭钼钽𬬹锎锫铏𫟹铰铒铬𫟸𫓴铪银𫓲𫟻铳铜𫓯𫓰铚𫟶铣铨铢铭铫铦衔铑铷铱铟铵铥' +
  '铕铯铐铞焊锐𨱇销锈锑锉铝镅锒锌钡𨱈铤铗𬭎锋𫓶铻锊锓𫓵铘锄锃锔锇铓铺锐铖锆锂铽锍锯𬬮钢𬬭锞𨱋录锖锫锩铔锥锕锟锤锱铮锛𫓻𫓽𬭚锬锭锜钱𫓹𫓾锦锚锠锡锢错录锰表铼镎𫓸锝锨锪𨱉钫钔锴锳𫔂炼锅镀𫔄锷铡钖锻锽锸锲锘锹锹𬭤𨱎锾鉴键锶锗针钟镁锿镅𫟿镑镰𫔅𬭩镕锁枪镉𫔈锤镈锝𫔇镃钨蓥镏铠铩锼镐镇镇𨱍镒镋镍镓鿔𨰾镌锁镎镞𨱌旋链𨱒镆镙𬭬镠镝铿锵𬭭镗镘镛铲镜镖镂𫔊𫓩錾镚铧镤镪䥽𬭸锈𫔌铙𨱑𫔍𫓱铴𫔎𨱓𨱔镣铹镦镡钟镫镢镨䦅锎锏镄𬭼𫓺' +
  '镌镰䦃镯镭铁镮铎铛𫔁𫟼镱锿铸鿭𫠁镬镔鉴鉴镲锧钻矿镴铄镳刨镥𬬻镧钥镵镶𫔔罐镊镩锣钻銮凿镢镋巨钟旋长门闩闪闫闬闭开闶𨸂闳闰𨸃闲闲间闵𫔯闸闹𫠂𫔰阂阁合阀哄闺闽阃阆闾阅阅𫔴阊阉阎阏阍阈阌阒板暗闱𬮱阔阕阑阇阗𫔶阘闿阖阙闯窥关阚阓阐辟阛闼厄坑峭陉陕陕升阵阴陈陆堙阳狭阴堤陧队阶𬮿陨坞际邻𬯎随险𬯀陦隐陇隶隶只隽虽双雏杂鸡离难云电沾霡𫕥雾𪵣霁雳霭叇灵叆靓静靔腼𫖃靥韧韧鼗巩绱秋鞋鞒𫖇缰鞑千袜鞯韦韧韨韩韪𫠅𫖔韬鞲韫𫖒袜' +
  '韭韵响页顶顷项顺顸须顼颂𫠆颀颃预顽颁顿𬱖颇领颌额𬱟颉颐颏𫖯头颒颊颋颕𫖳颔颈颓频赖颓𩓋𩖖𫖶颗悴腮题额颚颜颙颛颜𫖮愿颡颠类颟𫖹颢憔顾颤颥显颦颅颞颧风飐飑飒𩙥台刮飓𩙪飔飏飖飕𩙫飗飘飘飙飚𫗋飞翻饣饥饤饲饦𫗞饨饪饫饬饭飧饮饴𫗢𫗣饲饱饰饳饪饺饸饼糍饷养饵饹饻饽馁饿𫗦馂饾𫗧余肴馄馃饯馅𫗠𫗪馆𫗬𫗥糊𫗮糇饧喂馉馇𩠌糖馎糕饩馈馏馊馌馍馒馐馑馓馈馔膳饥饶飨𫗴餍馍馋𫗵𫗩馕余马驭冯𫘛驮驰驯驲𫘜驳𫘝驱𬳶𫘟𩧨驻驽驹𬳵驵驾骀驸𩧫' +
  '驶驼𫘞驷骂骈𫘠𩧲𩧴𬳽𫘡骇骃骆𩧺骎𫘣𬳿骏骋骍𫘤𫘧骓𫘥𫘦骔骒骑骐验𬴂𩨀骛骗𩨊𫘩𩨃𬴃𩨈𫘨鬃骙䯄𩨄骞骘骝腾𫘬𫘫𫘪驺骚骟𫘭𫠋骡蓦骜骖骠骢驱骅𩧯骕骁𬴊骣𫘯骄验骡𫘰惊驿骤驴骧骥骦𫘱骊骉肮腿鲠膀髅脏体髌髋髯发剃松鬃胡𩭹须𫘽鬓斗斗闹哄阋斗阄郁郁鬶魉魇鱼鱽𫚉鱾𩽹𫚌鲀鲁鲂𫚍鱿鲄𫠐𬶍鲅鲆𫚒𫚑𫚖𬶋鲌鲉鲏鲇鲐鲍鲋鲊鲒鲘鲞鲕𩽾𬶏𬶐䲟𫚓鲖鲔鲛鲑鲜𫚗𫚔鲓𫚛鲪𩾃鲝𫚚鲧鲠𩾁𫚙鲩鲤鲨鲬鲻鲯鲭鲞鲷鲴𫚡鲱鲵鲲鲳鲸鲮鲰𫚞鲶𩾇鲺𩽼鳀𬶟鲫𫚣鳊鳈鲗' +
  '鳂䲠鲽鳇𬶠𫚢䲡鳅鲾鳄𫚊鳆鳃𫚥鳁鳒鳑鳋鲥𫚕鳏𫚤䲢鳎鳐𫚦鳍鳁鲢鳌鳓鳘𬶭鲦鲣鲹鳗鳛𫚧鳔𬶨鳉𫚋鳙𫠒𩾌鳕鳖𫚪鳟鳝鳜鳞鲟𬶮鲼鲎鲙𫚫鳣鳡鳢鲿鲚𫚈鳠𫚭鳄鲈鲡鸟凫鸠凫鸤凤鸣鸢𫛛𪉃𫛚䴓𫛜𫛞𫛝鸩鸨雁鸦𫛤鸰𫛡鸵𫁡鸳𪉈鸲鸮鸱鸪𫛣鸯鸭𫛦鸸鸹𪉆𫛩鸻䴕鸿𫛪鸽䴔鸺鸼𫛥𬷕鹀鹃鹆鹁𪉍鹈鹅鹅𫛭鹄鹉𫛨𫛳鹌𫛱鹏鹐鹎雕鹊鸦鹓鹍䴖鸫鹑鹒𫛵𫛶鹋鹙𫛸鹕鹗𬸘鹖鹛𫛷鹜䴗鸧𫛯莺𫛫𬸣鹟鹤鹠鹡鹘鹣鹚鹚鹢鹞鸡𫛽䴘䴘鹝𫜀鹧𪉑鹥鸥鸷鹨𬸦𫜃𫛴鸶鹪𪉊𫜁鹔𬸪鹩燕鹫鹇鹇𫜄' +
  '鹬鹰鹭鸴𬸯㶉鹯䴙𫛢鹱莺鹲𬸚鸬𫛟鹴鹦鹳鹂鸾卤咸鹾碱碱盐丽麦𪎊麸面面𤿲曲𪎉𪎌曲面𫜑曲面么么黄黉点党黪霉黡黩黾鼋鼌蛙鳌鳖鼍冬鼹齐斋赍齑齿龀龁龂𬹼龅龇龃龆龄出龈啮𫜪龊龉𫜭𬺈𫠜𫜬龋𫜮腭龌𬺓𫜰龙厐庞䶮𫜲龚龛龟𩨎𨱆䜤䲤鿒';
var relayT2SMap = null;

// 按「码点」切字，不按 UTF-16 码元——字表里含 𬘯、𫄬 这类扩展区字（占两个码元），
// 用 charAt 逐位对表会让整张表错位：說→乱码、關→农、愛→乱码，繁体标题根本归一不了。
function relayChars(text) {
  var s = String(text || '');
  var out = [];
  var i = 0;
  while (i < s.length) {
    var c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      out.push(s.substr(i, 2));
      i += 2;
    } else {
      out.push(s.charAt(i));
      i += 1;
    }
  }
  return out;
}

/* 2.4.23：纯函数的有界结果缓存。
   排序时同一个标题/艺人会被反复算键（同一批候选每轮重排都要再算一次），
   而这些函数的入参在整次会话里高度重复。缓存满 3000 条就整表清空——
   清表是 O(1)，比维护 LRU 链表划算得多（这里要的是不掉帧，不是最高命中率）。
   返回值一律只读：调用方都只用 join / [0] / concat，不会原地改。 */
function relayMemoNew(limit) {
  var m = Object.create(null);
  var n = 0;
  return {
    get: function (k) { return m[k]; },
    has: function (k) { return m[k] !== undefined; },
    set: function (k, v) {
      if (n >= limit) { m = Object.create(null); n = 0; }
      m[k] = v; n++;
      return v;
    },
  };
}
var RELAY_KEYS_MEM = relayMemoNew(3000);
var RELAY_ARTIST_MEM = relayMemoNew(1500);
var RELAY_VER_MEM = relayMemoNew(1500);

function relayToSimplified(text) {
  var s = String(text || '');
  if (!relayT2SMap) {
    relayT2SMap = {};
    var srcC = relayChars(RELAY_T2S_SRC);
    var dstC = relayChars(RELAY_T2S_DST);
    for (var i = 0; i < srcC.length && i < dstC.length; i++) {
      relayT2SMap[srcC[i]] = dstC[i];
    }
  }
  var out = '';
  var chars = relayChars(s);
  for (var j = 0; j < chars.length; j++) {
    out += relayT2SMap[chars[j]] || chars[j];
  }
  return out;
}

// Public web-player developer token (iss: AMPWebPlay). It rotates roughly every
// 70 days; refreshDevToken() re-reads it from the bundle. This constant is the
// fallback if that refresh fails.
var DEV_TOKEN = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiIsImtpZCI6IldlYlBsYXlLaWQifQ.eyJpc3MiOiJBTVBXZWJQbGF5IiwiaWF0IjoxNzk2MTY0Mzc4LCJleHAiOjE4MDIyMTIzNzgsInJvb3RfaHR0cHNfb3JpZ2luIjpbImFwcGxlLmNvbSJdfQ.ZGvTwzo5y9urc1EO5ZC6RXtMNVwvVW7M9VC76YnRKir4C6jz5D_ZCY5xbRY8cRxDWL6TfNNtdYQtXbHYJM8o3w';

/** @type {Record<string,string>|null} */
var session = null;
var devToken = DEV_TOKEN;
// 内置令牌的 exp（1802212378 = 2027-06-14）。写在常量旁边就不用在插件里解 JWT
var DEV_TOKEN_EXP_MS = 1802212378000;
var DEV_TOKEN_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** 还剩 7 天以上就别去网页里翻令牌：那要拉首页 HTML 再拉 1~3MB 的播放器 bundle，登录时最明显的一等 */
function devTokenUsable(token) {
  if (!token) return false;
  // 内置令牌的 exp 是写死的常量；网页里翻出来的新令牌就地解一下 payload
  var exp = token === DEV_TOKEN ? DEV_TOKEN_EXP_MS : jwtExpMs(token);
  if (!exp) return true;   // 解不出来就照旧信任，别每次都去拉 bundle
  return Date.now() < exp - DEV_TOKEN_KEEP_MS;
}

/** 只取 JWT payload 里的 exp（毫秒）；失败返回 0。atob 在部分宿主运行时不存在，全部包住 */
function jwtExpMs(token) {
  try {
    var seg = String(token || '').split('.')[1];
    if (!seg || typeof atob !== 'function') return 0;
    var base = seg.replace(/-/g, '+').replace(/_/g, '/');
    var json = JSON.parse(atob(base));
    return (json && json.exp ? Number(json.exp) : 0) * 1000 || 0;
  } catch (e) {
    return 0;
  }
}

/** @param {import('../coda').Coda} coda */
module.exports.activate = function (coda) {
  // 重新激活时不沿用上一个实例留在内存里的凭证：真相只认宿主 keychain 里那份
  session = null;
  // 2.3.6：清掉老版本「没带账号」的资料库落盘，它们说不清属于哪个账号
  try { dropLegacyAcctKeys(); } catch (eLegacy) { }

  // 5.0.1：日志去重闸门。宿主给插件的 coda.log 是只读对象，5.0.0 里直接赋值
  // coda.log.warn 静默失效——实测同一句「内置源…· 1.5s」在 100ms 内照样落盘两遍。
  // 现在所有警告统一走 lgWarn：同文 2 秒内只留第一条，表到 500 条就清空防止长胖。
  var __warnSeenAt = Object.create(null);
  var __warnSeenN = 0;
  function lgWarn(m) {
    var k;
    try { k = typeof m === 'string' ? m : String(m); } catch (eK) { k = '?'; }
    var now = Date.now();
    var at = __warnSeenAt[k];
    if (at && now - at < 2000) return;
    if (++__warnSeenN > 500) { __warnSeenN = 0; __warnSeenAt = Object.create(null); }
    __warnSeenAt[k] = now;
    try { coda.log.warn(m); } catch (eW) { }
  }

  // ---- session state -------------------------------------------------------

  function loadSession() {
    try {
      var raw = coda.secrets.get(SESSION_SLOT);
      if (raw) session = JSON.parse(raw);
    } catch (e) {
      session = null;
    }
    return session;
  }

  function saveSession(cred) {
    session = cred;
    try {
      coda.secrets.set(SESSION_SLOT, JSON.stringify(cred || {}));
    } catch (e) {}
  }

  function currentCred() {
    return session || loadSession();
  }

  // 2.3.6：账号隔离。凭据里的 userid 是媒体令牌前 40 位，换号必然不同——
  // 用它给「资料库列表 / 喜爱歌曲 / 专辑艺人列表」的落盘加一层账号后缀。
  // 以前这三份只按会话槽存，换号后先把上个账号的资料库摆出来；再叠加
  // 「拉回 0 条就沿用旧表」的保护，上个账号的歌单就永远留在音乐库里了。
  var acctIdMemo = { cred: null, id: '' };
  function acctId() {
    var c = null;
    try { c = currentCred(); } catch (e) { c = null; }
    if (!c) return 'anon';
    if (acctIdMemo.cred === c && acctIdMemo.id) return acctIdMemo.id;
    var raw = String(c.userid || '') + '|' + String(c.token || '');
    var h = 0;
    for (var i = 0; i < raw.length; i++) { h = (h * 31 + raw.charCodeAt(i)) >>> 0; }
    var id = h.toString(36);
    acctIdMemo = { cred: c, id: id };
    return id;
  }
  /** 老版本没有账号后缀的键：一律当「说不清是谁的」，进来就删掉 */
  function dropLegacyAcctKeys() {
    var legacy = ['am-fav-info:' + SESSION_SLOT, 'am-libpl-rows:' + SESSION_SLOT,
      'am-librows-playlists:' + SESSION_SLOT, 'am-librows-albums:' + SESSION_SLOT,
      'am-librows-artists:' + SESSION_SLOT];
    for (var i = 0; i < legacy.length; i++) {
      try { if (coda.storage.get(legacy[i], 'null') !== 'null') coda.storage.remove(legacy[i]); } catch (e) { }
    }
  }

  function hasSession() {
    var c = currentCred();
    return !!(c && (c.token || c.cookie));
  }

  // ---- token extraction ---------------------------------------------------

  var JWT_RE = /^eyJ[\w-]+\.eyJ[\w-]+\./;

  function looksLikeJwt(v) {
    return typeof v === 'string' && JWT_RE.test(v);
  }

  function tokenFromCookies(cookies) {
    if (!cookies) return '';
    var i, c;
    // 1) exact AM user-token cookie. The media-user-token is an opaque blob
    //    (not a JWT), so it must be accepted on the cookie name alone.
    for (i = 0; i < cookies.length; i++) {
      c = cookies[i];
      if (c.name && /^media-user-token$/i.test(c.name)) return c.value;
    }
    // 2) any cookie whose name mentions token/user and holds a JWT
    for (i = 0; i < cookies.length; i++) {
      c = cookies[i];
      if (c.name && /token|user/i.test(c.name) && looksLikeJwt(c.value)) return c.value;
    }
    // 3) any JWT-shaped cookie value
    for (i = 0; i < cookies.length; i++) {
      if (looksLikeJwt(cookies[i].value)) return cookies[i].value;
    }
    return '';
  }

  // Some session restores hand back only the cookie header string (no parsed
  // array); pull the opaque media-user-token straight out of it.
  function tokenFromHeader(header) {
    if (!header) return '';
    var m = /(?:^|;\s*)media-user-token=([^;]+)/i.exec(header);
    if (!m) return '';
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }

  // Make sure the stored credential carries both the cookie header and the
  // user-token, even when the login callback only returned the header.
  function normalizeCred(cred) {
    if (!cred) return cred;
    if (!cred.token) cred.token = tokenFromHeader(cred.cookie);
    return cred;
  }

  // Re-read the AMPWebPlay developer token from the web player bundle. Best-effort;
  // returns the fallback constant if anything fails.
  async function refreshDevToken() {
    // 令牌没过期就直接用：省掉两次大请求（首页 + bundle）
    if (devTokenUsable(devToken)) return devToken;
    try {
      var home = await coda.net.fetch(HOME, { timeout: 8000 });
      var html = await home.text();
      var m = /\/assets\/index~[A-Za-z0-9_-]+\.js/.exec(html);
      if (!m) return devToken;
      var bundle = await coda.net.fetch('https://music.apple.com' + m[0], { timeout: 12000 });
      var js = await bundle.text();
      var t = /\$a="(eyJ[^"]+)"/.exec(js);
      if (t && looksLikeJwt(t[1])) devToken = t[1];
    } catch (e) {}
    return devToken;
  }

  // 批量请求的并发数：太多会被网关限流，四到六之间稳
  var PARALLEL = 4;

  /** 宿主有时不传 limit/offset，直接 String(undefined) 会把 "undefined" 送进 query（400） */
  function numOr(v, def) {
    var n = Number(v);
    return isFinite(n) && n >= 0 ? Math.floor(n) : def;
  }

  /** 宿主可能传对象（{id}）也可能直接传 id 字符串，统一取出 */
  /** 1.3.3 移除 1.2.1 引入的「旧 id 别名表」：宿主 Track.id 是 handle 的 SHA256 哈希，
   *  把哈希字符串再当 handle 吐出去只会得到第三个不相干的 id——纯噪音（曾出现 44 首却 集合 45）。
   *  现在集合条数恒等于「首 + 补 − 屏蔽」，一眼可核对。 */

  /** 收藏成功到「喜爱歌曲」真收录之间有几十秒延迟，宿主的刷新正好落在缝里：
   *  它会拿 Apple 当时还没收录的列表把 likedTrackIDs 盖掉，星就灭了。
   *  收藏时把这首歌原样记下来（用宿主传的那个 id），刷新时补回集合里，
   *  等 Apple 收录完，真实条目会顶掉这条补偿。 */
  var PENDING_KEY = 'am-liked-pending';
  var PENDING_TTL = 30 * 60 * 1000;
  /** 收藏后 Apple 的「喜爱歌曲」几秒内就收录：2026-12 实测（真实账号 + amp-api）
   *  写评分 0.5 秒返回、2.0 秒可读、2.8 秒进列表；取消后 2.3 秒评分消失、3.3 秒移出列表。
   *  宽限期只留网络抖动的余量，留太久反而会把「官方 App 刚取消」的星一起压着不灭。 */
  // 3.7.1：10 秒 → 60 秒。跨区收藏（内容区港区 / 账号国区）落进「喜爱歌曲」会慢一拍，
  // 10 秒就删掉补偿条会让星在十几秒后自己灭，用户看到的就是「加入收藏失败」。
  var PENDING_GRACE = 60 * 1000;
  var pendingLiked = null;
  function pendingMap() {
    if (pendingLiked) return pendingLiked;
    pendingLiked = {};
    try {
      var v = coda.storage.get(PENDING_KEY, null);
      if (v && typeof v === 'object') pendingLiked = v;
    } catch (e) { pendingLiked = {}; }
    return pendingLiked;
  }
  function pendingSave() {
    try { coda.storage.set(PENDING_KEY, pendingMap()); } catch (e) { }
  }
  function pendingKey(id, cat) { return String(cat || id || ''); }
  function pendingRemember(id, cat, item) {
    id = String(id || '');
    cat = /^\d+$/.test(String(cat || '')) ? String(cat) : '';
    if (!id && !cat) return;
    var m = pendingMap();
    m[pendingKey(id, cat)] = {
      id: id, cat: cat, at: Date.now(),
      t: (item && item.title) || '', al: (item && item.album) || '',
      ar: (item && item.artists) || [], d: (item && item.durationMs) || 0,
      c: (item && item.coverUrl) || '',
      is: localSongIsrc(item),   // 1.7.0：跨区去重要靠它，否则补出来的行会多一份
    };
    var keys = Object.keys(m);
    if (keys.length > 200) {
      keys.sort(function (a, b) { return (m[a] && m[a].at || 0) - (m[b] && m[b].at || 0); });
      for (var i = 0; i < keys.length - 200; i++) delete m[keys[i]];
    }
    pendingSave();
  }
  function pendingForget(id, cat) {
    // 1.3.4 命中任一把钥匙都算（以前只看 cat，cat 缺失时留下的补偿记录会变成僵尸）
    var m = pendingMap(), id2 = String(id || ''), cat2 = String(cat || ''), hit = false;
    for (var k in m) {
      if (!m.hasOwnProperty(k)) continue;
      var p = m[k];
      if (String(m[k] && p.id || '') === id2 || String(m[k] && p.cat || '') === cat2 || k === cat2 || k === id2) {
        delete m[k]; hit = true;
      }
    }
    if (hit) pendingSave();
  }

  /** 3.7.2：本机收藏标记。
   *  内容是别区版权、账号区服目录里查不到这只录音时（真机：账号国区 + 内容区港区，部分曲目
   *  只在港区上架），/v1/me/favorites 必然 404，写评分也只落在别区——服务端过一会儿就会把它
   *  从账号的「喜爱歌曲」里移出，插件一补写、服务端一移出，星就一直闪，用户看到的就是
   *  「加入收藏失败」。这种曲目只能本机保存：补偿表标记 local 后不过期，星稳定亮着，
   *  也不再反复补写。 */
  function pendingMarkLocal(cat) {
    cat = String(cat || '');
    if (!/^\d+$/.test(cat)) return false;
    var m = pendingMap();
    var hit = false;
    for (var k in m) {
      if (!m.hasOwnProperty(k) || !m[k]) continue;
      if (String(m[k].cat || '') === cat || k === cat) { m[k].local = 1; hit = true; }
    }
    if (hit) pendingSave();
    return hit;
  }
  function pendingIsLocal(cat) {
    cat = String(cat || '');
    if (!cat) return false;
    var m = pendingMap();
    for (var k in m) {
      if (!m.hasOwnProperty(k) || !m[k]) continue;
      if (m[k].local && (String(m[k].cat || '') === cat || k === cat)) return true;
    }
    return false;
  }
  function pendingLocalClear(cat) {    cat = String(cat || '');
    var m = pendingMap(), hit = false;
    for (var k in m) {
      if (!m.hasOwnProperty(k) || !m[k]) continue;
      if (m[k].local && (String(m[k].cat || '') === cat || k === cat)) { delete m[k]; hit = true; }
    }
    if (hit) pendingSave();
    return hit;
  }

  /** 3.7.4：本机收藏的条数（补偿表里标了 local 的记录）。服务端的曲目数里永远不含它们，
   *  资料库歌单卡和歌单页页头要显示「服务端 + 本机」的总数时就用这个补。 */
  function pendingLocalCount() {
    var m = pendingMap(), n = 0;
    for (var k in m) {
      if (!m.hasOwnProperty(k) || !m[k]) continue;
      if (m[k].local) n++;
    }
    return n;
  }

  /** 3.7.6：本地库里带 lo:1 的条数（真实落盘的本机收藏）。和 pendingLocalCount 对不上
   *  就说明有一侧漏了——日志里两个数一起打，才看得出是「补偿表丢了」还是「本地库被剪了」。 */
  function localOnlyStored() {
    var d = localLibData(), n = 0;
    for (var k in d.sg) {
      if (d.sg[k] && d.sg[k].lo) n++;
    }
    return n;
  }

  /** 3.7.6：本机收藏自愈。真机上出现过「补偿表里还标着 local，本地库那行却在某次刷新的
   *  并集/剪枝里丢了」，结果星灭、歌单页少一首，而且从日志看不出是哪一步丢的。
   *  这里每轮喜欢列表刷新前，按补偿表把缺的行补回去、把丢掉的 lo 标记补回来，
   *  补偿表是本机收藏的唯一真源。 */
  function localOnlyEnsure() {
    var m = pendingMap(), healed = 0;
    if (!m) return 0;
    var d = localLibData();
    for (var k in m) {
      if (!m.hasOwnProperty(k) || !m[k] || !m[k].local) continue;
      var p = m[k];
      var cat = String(p.cat || '');
      if (!/^\d+$/.test(cat)) continue;
      var row = {
        id: cat, title: p.t || '', album: p.al || '', durationMs: p.d || 0,
        artists: Array.isArray(p.ar) ? p.ar : [], data: { catalogId: cat },
      };
      if (p.is) row.isrc = p.is;
      if (p.c) row.coverUrl = p.c;
      var key = localSongKeyOf(row), e = null, kk;
      for (kk in d.sg) {
        var cand = d.sg[kk];
        if (!cand) continue;
        if (kk === key) { e = cand; break; }
        if (p.is && cand.i === p.is) { e = cand; break; }
      }
      if (!e) {
        try { localSongSet(row, true, { keepForever: true }); healed++; } catch (e2) { }
      } else if (!e.lo) {
        e.lo = 1; e.hold = Date.now() + 3650 * 24 * 3600 * 1000;
        healed++;
        try { localLibFlush(); } catch (e3) { }
      }
    }
    if (healed) {
      try { lgWarn('AM 收藏：本机收藏自愈 ' + healed + ' 条（补偿表还在，本地库那一行丢了或掉了标记）'); } catch (e4) { }
    }
    return healed;
  }

  /** 3.7.5：本机收藏曲目的可见标记。宿主列表每行的灰色副标题是「艺人 - 专辑」，
   *  把标记挂在专辑尾巴上，用户一眼就能分出「这条是我本机收的、Apple 账号里其实没有」，
   *  不会再去苹果原版 App 里找它。只改展示用副本，不动本地库里的原值（指纹/去重要用原专辑名）。 */
  var LOCAL_ONLY_MARK = '本机收藏';
  function markLocalOnlyAlbum(album) {
    var a = String(album || '');
    if (a.indexOf('· ' + LOCAL_ONLY_MARK) >= 0) return a;
    return a ? (a + ' · ' + LOCAL_ONLY_MARK) : LOCAL_ONLY_MARK;
  }

  function pendingFill(list) {
    var m = pendingMap(), now = Date.now(), out = list.slice(), i, k;
    var have = {}, cat = {};
    for (i = 0; i < list.length; i++) {
      have[String(list[i].id)] = 1;
      if (list[i].data && list[i].data.catalogId) cat[String(list[i].data.catalogId)] = 1;
    }
    var added = 0, dropped = false;
    for (k in m) {
      if (!m.hasOwnProperty(k)) continue;
      var p = m[k];
      if (!p) { delete m[k]; dropped = true; continue; }
      var age = now - (p.at || 0);
      var present = (p.cat && (cat[p.cat] || have[p.cat])) || (p.id && have[p.id]);
      // 1.3.4 补偿表只是「收藏到 Apple 收录」之间的临时桥，不能变成常驻条目：
      //  · Apple 列表里已经有了 → 记录没用，删掉；
      //  · Apple 列表里始终没有、又过了宽限期（说明这次收藏根本没落地，或被别处取消了）
      //    → 也不再补，删掉。否则星会一直亮着，而歌单页早就没了这首歌。
      if (present) {
        if (p.local) {
          // 3.7.6：本机收藏突然被服务端收录，说明 Apple 那边补上了这只录音（下架又上架）。
          // 记录留着没意义，但要在日志里留痕，否则以后看「本机收藏少了」没法判断是丢了还是转正了。
          try { lgWarn('AM 收藏：本机收藏 ' + (p.cat || p.id || '') + ' 已出现在服务端列表，转正'); } catch (ePL) { }
        }
        delete m[k]; dropped = true; continue;
      }
      // 3.7.2：本机收藏（账号区目录里根本没有这首歌）永远等不到 Apple 收录，
      // 过期删记录只会把用户的星摘掉，所以这类记录不过期。
      if (!p.local && age > PENDING_GRACE) { delete m[k]; dropped = true; continue; }
      if (!p.local && age > PENDING_TTL) { delete m[k]; dropped = true; continue; }
      var ids = [];
      // 只有「目录 id」这条能对上播放页那颗星；p.id 本身是宿主算出的哈希，再当 handle 用会跑偏。
      if (p.cat) { if (!have[p.cat] && !cat[p.cat]) ids.push(p.cat); }
      else if (p.id && !have[p.id]) ids.push(p.id);
      for (i = 0; i < ids.length; i++) {
        var o = {
          id: String(ids[i]), title: p.t || '', album: p.local ? markLocalOnlyAlbum(p.al) : (p.al || ''),
          durationMs: p.d || 0, artists: Array.isArray(p.ar) ? p.ar : [],
          data: { catalogId: p.cat || '' },
        };
        if (p.is) o.isrc = p.is;
        if (p.c) o.coverUrl = p.c;
        out.push(o);
        have[String(ids[i])] = 1;
        added++;
      }
    }
    if (dropped) pendingSave();
    out._pendingAdded = added;
    return out;
  }

  /** 3.7.3：把「本机收藏」的那几条并进任意歌曲列表（不删补偿记录）。
   *  与 pendingFill 的差别：pendingFill 会顺手清过期/已收录的记录，适合「这份列表就是收藏集合」
   *  的场景；歌单详情里的曲目列表是服务端给的固定结果，本机收藏永远等不到它收录，
   *  所以这里只做只读合并，并把这几条标成已喜欢，让列表里的星也是亮的。 */
  function appendLocalOnlyRows(list) {
    var out = (list || []).slice(), have = {}, added = 0, i, k;
    for (i = 0; i < out.length; i++) {
      have[String(out[i].id)] = 1;
      if (out[i].data && out[i].data.catalogId) have[String(out[i].data.catalogId)] = 1;
      var isr0 = String(out[i].isrc || (out[i].data && out[i].data.isrc) || '');
      if (isr0) have['isrc:' + isr0] = 1;
    }
    var m = pendingMap();
    for (k in m) {
      if (!m.hasOwnProperty(k)) continue;
      var p = m[k];
      if (!p || !p.local) continue;
      var key = String(p.cat || p.id || '');
      if (!key || have[key] || have[k]) continue;
      var o = {
        id: key, title: p.t || '', album: markLocalOnlyAlbum(p.al),
        durationMs: p.d || 0, artists: Array.isArray(p.ar) ? p.ar : [],
        data: { catalogId: p.cat || '' },
      };
      if (p.is) o.isrc = p.is;
      if (p.c) o.coverUrl = p.c;
      o.isLiked = true; o.liked = true; o.favorite = true; o.isFavorite = true;
      out.push(o);
      have[key] = 1;
      if (p.is) have['isrc:' + p.is] = 1;
      added++;
    }
    // 3.8.1：补偿表是会过期的（重启、TTL 到点、并集剪枝），只认它就会出现
    // 「当众收藏一下歌单里有，过一会儿点进歌单又没了」。本机收藏的真源是本地库
    // 里带 lo 标记的那几条（本机收藏 keepForever），这里一并只读合并。
    var d8 = {}, sg = {}, lo8 = 0;
    try { d8 = localLibData(); sg = d8.sg || {}; } catch (e8) { sg = {}; }
    for (k in sg) {
      if (!sg.hasOwnProperty(k)) continue;
      var e8 = sg[k];
      if (!e8 || !e8.lo || !e8.s) continue;
      var src8 = e8.s;
      var key8 = String(src8.data && src8.data.catalogId || k || '');
      var is8 = String(e8.i || src8.isrc || '');
      if (!key8 || have[key8]) continue;
      if (is8 && have['isrc:' + is8]) continue;
      var o8 = {
        id: key8, title: src8.title || '', album: markLocalOnlyAlbum(src8.album),
        durationMs: Number(src8.durationMs) || 0,
        artists: Array.isArray(src8.artists) ? src8.artists.slice() : [],
        data: { catalogId: key8 },
      };
      if (is8) o8.isrc = is8;
      if (src8.coverUrl) o8.coverUrl = src8.coverUrl;
      o8.isLiked = true; o8.liked = true; o8.favorite = true; o8.isFavorite = true;
      out.push(o8);
      have[key8] = 1;
      if (is8) have['isrc:' + is8] = 1;
      lo8++;
    }
    added += lo8;
    return { rows: out, added: added, localLib: lo8 };
  }

  /** coda.storage 到底能不能用，一次说清（只在第一次刷新时打一行）。 */
  var storageProbeSaid = false;
  function storageProbe() {
    if (storageProbeSaid) return '';
    storageProbeSaid = true;
    try {
      coda.storage.set('am-probe', { t: Date.now() });
      var back = coda.storage.get('am-probe', null);
      return back ? '存储OK' : '存储写入未回读';
    } catch (e) { return '存储异常 ' + (e && e.message); }
  }

  /** 反过来那条缝：取消收藏后，Apple 的「喜爱歌曲」还会把这歌挂一分钟左右，
   *  期间每次刷新都会把它塞回集合，宿主的星就又亮回去（点完取消，星还是亮的）。
   *  这里记下「刚取消」的曲目，刷新时从集合里剔掉；等 Apple 真把它拿下就自动清记录。 */
  var UNLIKED_KEY = 'am-unliked';
  var UNLIKED_TTL = 15 * 60 * 1000;
  var unlikedCache = null;
  function unlikedMap() {
    if (unlikedCache) return unlikedCache;
    unlikedCache = {};
    try {
      var v = coda.storage.get(UNLIKED_KEY, null);
      if (v && typeof v === 'object') unlikedCache = v;
    } catch (e) { unlikedCache = {}; }
    return unlikedCache;
  }
  function unlikedSave() {
    try { coda.storage.set(UNLIKED_KEY, unlikedMap()); } catch (e) { }
  }
  function unlikedRemember(id, cat) {
    var key = String(cat || id || '');
    if (!key) return;
    var m = unlikedMap();
    m[key] = { id: String(id || ''), cat: String(cat || ''), at: Date.now() };
    var keys = Object.keys(m);
    if (keys.length > 200) {
      keys.sort(function (a, b) { return (m[a] && m[a].at || 0) - (m[b] && m[b].at || 0); });
      for (var i = 0; i < keys.length - 200; i++) delete m[keys[i]];
    }
    unlikedSave();
  }
  function unlikedForget(id, cat) {
    var m = unlikedMap(), i2 = String(id || ''), c2 = String(cat || ''), hit = false;
    for (var k in m) {
      if (!m.hasOwnProperty(k)) continue;
      var p = m[k] || {};
      if (k === c2 || k === i2 || String(p.id || '') === i2 || String(p.cat || '') === c2) { delete m[k]; hit = true; }
    }
    if (hit) unlikedSave();
  }
  /** 1.4.2 常驻「点过喜欢」登记表：把用户确认喜欢过的歌（以及每次刷新时资料库里现成的
   *  喜欢曲目）长期记住，刷新时逐条核对。
   *  1.3.6 只盯收藏后的 5 分钟、补两次就收手，过了窗口再掉就没人管——真机上同一首歌被
   *  Apple 反复从「喜爱歌曲」里掉出去，星一会儿亮一会儿灭。
   *  现在的判别办法是问评分本身：
   *    · 评分还是 1，只是列表里没有 → Apple 侧丢了这条关联，补写评分把它拉回列表；
   *    · 评分已经不是 1（在官方 App / 别的设备取消了）→ 跟着取消，不再补。
   *  这样既能把 Apple 掉掉的歌补回来，也不会跟用户在官方 App 里的取消操作对打。 */
  var WATCH_KEY = 'am-like-watch';
  var WATCH_TTL = 30 * 24 * 60 * 60 * 1000;   // 登记保留 30 天
  var WATCH_MAX = 800;
  var WATCH_TRIES = 8;                        // 同一首补写 8 次还掉就收手
  var WATCH_COOLDOWN = 120 * 1000;            // 同一首 2 分钟内不重复补
  var WATCH_SETTLE = 20 * 1000;               // 刚点完的 20 秒先等 Apple 收录（实测 3 秒内到位）
  var watchCache = null;
  function watchMap() {
    if (watchCache) return watchCache;
    watchCache = {};
    try {
      var v = coda.storage.get(WATCH_KEY, null);
      if (v && typeof v === 'object') watchCache = v;
    } catch (e) { watchCache = {}; }
    return watchCache;
  }
  function watchSave() {
    try { coda.storage.set(WATCH_KEY, watchMap()); } catch (e) { }
  }
  function watchRemember(id, cat, item) {
    var key = String(cat || id || '');
    if (!key) return;
    var m = watchMap();
    m[key] = {
      id: String(id || ''), cat: /^\d+$/.test(String(cat || '')) ? String(cat) : '',
      at: Date.now(), tries: 0,
      t: (item && item.title) || '', al: (item && item.album) || '',
      ar: (item && item.artists) || [], d: (item && item.durationMs) || 0,
      c: (item && item.coverUrl) || '',
    };
    var keys = Object.keys(m);
    if (keys.length > WATCH_MAX) {
      keys.sort(function (a, b) { return (m[a] && m[a].at || 0) - (m[b] && m[b].at || 0); });
      for (var i = 0; i < keys.length - WATCH_MAX; i++) delete m[keys[i]];
    }
    watchSave();
  }
  function watchForget(id, cat) {
    var m = watchMap(), i2 = String(id || ''), c2 = String(cat || ''), hit = false;
    for (var k in m) {
      if (!m.hasOwnProperty(k)) continue;
      var p = m[k] || {};
      if (k === c2 || k === i2 || String(p.id || '') === i2 || String(p.cat || '') === c2) { delete m[k]; hit = true; }
    }
    if (hit) watchSave();
  }
  /** 一次刷新里最多补回几首，别在一次刷新里连发一串写请求 */
  var WATCH_FIX_PER_REFRESH = 3;
  /** 返回这次真正补回的条数，调用方写进日志 */
  async function watchGuard(list) {
    var m = watchMap(), now = Date.now(), present = {}, i, k, changed = false, fixed = 0;
    for (i = 0; i < list.length; i++) {
      present[String(list[i].id)] = 1;
      if (list[i].data && list[i].data.catalogId) present[String(list[i].data.catalogId)] = 1;
    }
    // 列表里现成的喜欢曲目一并登记：以后它们掉了才知道该补
    for (i = 0; i < list.length; i++) {
      var c0 = String((list[i].data && list[i].data.catalogId) || '');
      if (!/^\d+$/.test(c0)) continue;
      var e0 = m[c0];
      if (e0) { if (!e0.seen) { e0.seen = 1; changed = true; } }
      else {
        m[c0] = { id: String(list[i].id || ''), cat: c0, at: now, tries: 0, seen: 1 };
        changed = true;
      }
    }
    var keys = Object.keys(m);
    for (i = 0; i < keys.length; i++) {
      if (fixed >= WATCH_FIX_PER_REFRESH) break;
      k = keys[i];
      var p = m[k];
      if (!p || !p.cat) { delete m[k]; changed = true; continue; }
      if (present[p.cat]) continue;
      // 3.7.2：本机收藏的曲目（账号区没有这只录音）补也补不进去，
      // 反复 PUT 只会在服务端「加一下、踢一下」之间来回闪，直接不再补。
      if (pendingIsLocal(p.cat)) { delete m[k]; changed = true; continue; }
      if (now - (p.at || 0) > WATCH_TTL || (p.tries || 0) >= WATCH_TRIES) { delete m[k]; changed = true; continue; }
      // 刚点完的头 2 分半，列表本来就可能还没收录，交给补偿表，不算「掉了」
      if (!p.seen && (now - (p.at || 0)) < WATCH_SETTLE) continue;
      if (p.last && now - p.last < WATCH_COOLDOWN) continue;
      // 问服务器：评分还在就只是列表丢了这条，补；评分也清了，可能是官方 App 取消、
      // 也可能是 Apple 连评分一起丢了——后者没法从接口分辨，所以每首歌 6 小时内只挽救一次，
      // 还掉就认定是真取消，跟着走，不跟用户在官方 App 里的操作对拉。
      var st = null;
      try { st = await ratingNow(p.cat); } catch (e) { st = null; }
      if (st === null) continue;   // 问不出来就下次刷新再说，不瞎补
      // 1.4.4 起不再「挽救」评分已被清掉的歌：实测官方取消 3 秒内就落到评分上，
      // 评分没了就是用户真的取消了。以前每首 6 小时挽救一次，会把用户刚在官方
      // 取消的歌又点亮一遍——两套状态对拉，就是"打架"最直接的来源。
      if (st === false) {
        delete m[k]; changed = true;
        pendingForget(p.id, p.cat);   // 连之前挽救留下的补偿一起撤掉，星立刻熄
        lgWarn('AM 收藏：' + p.cat + ' 评分已清（官方 App 取消），跟着取消');
        continue;
      }
      p.last = now; p.tries = (p.tries || 0) + 1; changed = true;
      try {
        await rateSong(p.cat, true);
        ratingCache[p.cat] = { v: 1, at: Date.now() };
        // 补写后重新武装补偿表，让星在 Apple 重新收录之前保持点亮
        pendingRemember(p.id, p.cat, { title: p.t, album: p.al, artists: p.ar, durationMs: p.d, coverUrl: p.c });
        // 3.7.2：补写这一发也未必留得住（账号区目录里没有这只录音时，服务端过会儿还会移出）。
        // 既然用户点过喜欢、评分也还在，就把这条升级成「本机收藏」：星不再被列表刷新摘掉，
        // 下次刷新也不会再来补写第二遍。
        try { pendingMarkLocal(p.cat); } catch (eLM) { }
        try {
          localSongSet({
            id: p.id, isrc: p.is, title: p.t, album: p.al,
            artists: p.ar, durationMs: p.d, coverUrl: p.c,
            data: { catalogId: p.cat },
          }, true, { keepForever: true });
        } catch (eLSW) { }
        fixed++;
        lgWarn('AM 收藏：' + (st === true
          ? 'Apple 把 ' + p.cat + ' 从喜爱歌曲掉了（评分仍在），已补回'
          : 'Apple 把 ' + p.cat + ' 的喜欢一起清了，已补回一次') + '（第 ' + p.tries + ' 次）');
        if (p.tries >= WATCH_TRIES) lgWarn('AM 收藏：' + p.cat + ' 补了 ' + p.tries + ' 次仍掉，停止自动补');
      } catch (e) { /* 补写失败就等下一次刷新 */ }
    }
    if (changed) watchSave();
    return fixed;
  }

  function unlikedFilter(list) {
    var m = unlikedMap(), now = Date.now(), out = [], removed = 0, dropped = false, i, k;
    var present = {};
    for (i = 0; i < list.length; i++) {
      var sid = String(list[i].id);
      present[sid] = 1;
      if (list[i].data && list[i].data.catalogId) present[String(list[i].data.catalogId)] = 1;
    }
    for (k in m) {
      if (!m.hasOwnProperty(k)) continue;
      var p = m[k] || {};
      var age = now - (p.at || 0);
      // Apple 已经把它拿下（列表里彻底没有），或者已过保留期，就不再屏蔽。
      if ((!present[k] && !present[p.id] && age > 60000) || age > UNLIKED_TTL) { delete m[k]; dropped = true; }
    }
    if (dropped) unlikedSave();
    for (i = 0; i < list.length; i++) {
      var id = String(list[i].id);
      var cat = String((list[i].data && list[i].data.catalogId) || '');
      if (m[id] || (cat && m[cat])) { removed++; continue; }
      out.push(list[i]);
    }
    out._unlikedHidden = removed;
    out._pendingAdded = list._pendingAdded || 0;
    return out;
  }

  function keyOf(x) {
    if (x == null) return '';
    var v;
    if (typeof x === 'string' || typeof x === 'number') v = String(x);
    else {
      // 1.5.4：宿主个别路径只把 id 藏在 data 里，读不到就当「缺少 id」直接失败，
      // 表现就是点了没反应。几种常见位置都认。
      // 2.4.23：这里原本在 9300 行附近还有第二份 keyOf（认 data.catalogId / key / shelfId），
      // 函数声明提升后它把这份盖掉了——「剥 a. 前缀」「data.libraryId」整段成了死代码。
      // 现在合并成一份：位置全认，前缀照剥。
      v = String(x.id || (x.data && (x.data.id || x.data.libraryId || x.data.catalogId)) ||
        x.libraryId || x.catalogId || x.key || x.shelfId || '');
    }
    // 实测宿主会把歌曲 id 包成 a.536030697，Apple 的路径不认这个前缀（40008 Invalid Path Value）。
    // 只剥 a.，i./l./p./pl. 是 Apple 自己的资料库前缀，剥了反而找不到。
    var m = /^a\.(\d+)$/.exec(v);
    return m ? m[1] : v;
  }

  // ---- lyrics: TTML -> LRC -------------------------------------------------

  /** item 里能直接读到的 catalog id（data 随宿主往返，通常都在） */
  function catalogIdOf(item) {
    var d = item && item.data;
    if (!d) return '';
    if (d.catalogId && /^\d+$/.test(String(d.catalogId))) return String(d.catalogId);
    if (d.playParams && d.playParams.id && /^\d+$/.test(String(d.playParams.id))) return String(d.playParams.id);
    return '';
  }

  // i.xxx → catalog id；换不到记 0，别反复问
  var libraryCatalogIds = {};
  var libraryCatalogCount = 0;

  async function libraryCatalogId(id) {
    if (libraryCatalogIds[id] != null) return libraryCatalogIds[id] || '';
    var cid = '';
    try {
      var json = await api('/v1/me/library/songs/' + id, { quiet: true, timeout: 6000 });
      var row = dataList(json)[0];
      var playId = row && row.attributes && row.attributes.playParams && row.attributes.playParams.id;
      if (playId && /^\d+$/.test(String(playId))) cid = String(playId);
    } catch (e) {
      cid = '';
    }
    if (libraryCatalogCount > 300 && libraryCatalogIds[id] == null) {
      libraryCatalogIds = {};
      libraryCatalogCount = 0;
    }
    if (libraryCatalogIds[id] == null) libraryCatalogCount++;
    libraryCatalogIds[id] = cid || 0;
    return cid;
  }
  // Apple 的歌词是 TTML：段落 <p begin end> 是行，段内 <span begin end> 是词。
  // 行级时间轴给 lrc，词级时间轴拼成 yrc（宿主 parseYRCSyllableLine 读的就是它），
  // 有词级时逐字高亮才生效；某些曲目只给到行，那就只交 lrc。

  function ttmlMs(value) {
    if (value == null) return null;
    var parts = String(value).trim().split(':');
    var sec;
    if (parts.length === 3) sec = parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseFloat(parts[2]);
    else if (parts.length === 2) sec = parseInt(parts[0], 10) * 60 + parseFloat(parts[1]);
    else sec = parseFloat(parts[0]);
    if (!isFinite(sec) || sec < 0) return null;
    return Math.round(sec * 1000);
  }

  function ttmlAttr(head, name) {
    var m = new RegExp('\\b' + name + '=("([^"]*)"|\'([^\']*)\')').exec(head || '');
    return m ? (m[2] != null ? m[2] : m[3]) : null;
  }

  function ttmlUnescape(text) {
    return String(text || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ');
  }

  /** 去掉日语振假名的注音部分（tts:ruby 的 text / textContainer），只留基文本 */
  function ttmlStripRuby(html) {
    if (html.indexOf('tts:ruby') < 0) return html;
    var re = /<(\/?)span\b([^>]*)>/g;
    var out = '', last = 0, skip = 0, m;
    while ((m = re.exec(html))) {
      if (skip === 0) out += html.slice(last, m.index);
      if (m[1] === '/') { if (skip > 0) skip--; }
      else if (/tts:ruby="(?:text|textContainer)"/.test(m[2] || '')) skip++;
      last = m.index + m[0].length;
    }
    if (skip === 0) out += html.slice(last);
    return out;
  }

  /** 取某段里 span 的直接子节点，嵌套内容一并带上，gapAfter 是它后面到下一个 span 之间的裸文本 */
  function ttmlChildSpans(body) {
    var out = [];
    var re = /<(\/?)span\b([^>]*)>/g;
    var depth = 0, cur = null, m;
    var lastClose = 0;
    while ((m = re.exec(body))) {
      if (m[1] === '/') {
        if (depth === 1 && cur) {
          cur.inner = body.slice(cur.contentStart, m.index);
          cur.endIndex = m.index + m[0].length;
          out.push(cur);
          lastClose = cur.endIndex;
          cur = null;
        }
        if (depth > 0) depth--;
        continue;
      }
      if (depth === 0) {
        // 上一层 span 结束到这一个 span 开始的裸文本
        if (out.length) out[out.length - 1].gapAfter = body.slice(lastClose, m.index);
        cur = { head: m[2] || '', contentStart: m.index + m[0].length };
      }
      if (!/\/\s*$/.test(m[2] || '')) depth++;
    }
    return out;
  }

  /** TTML -> { lrc, yrc }；两者文本完全一致，只是 yrc 多了词级时间轴 */
  function ttmlLyrics(ttml) {
    if (!ttml) return { lrc: '', yrc: '' };
    var rows = [];
    var re = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
    var m;
    while ((m = re.exec(ttml))) {
      var head = m[1] || '';
      var body = m[2] || '';
      // 翻译 / 音译 / 日文读音都是独立的 p，别混进正文
      var role = ttmlAttr(head, 'ttm:role') || ttmlAttr(head, 'itunes:role') || '';
      if (/^x-/.test(role)) continue;
      var begin = ttmlMs(ttmlAttr(head, 'begin'));
      if (begin == null) continue;
      var end = ttmlMs(ttmlAttr(head, 'end'));

      // 只取 <p> 的直接子 span：背景人声 x-bg、Ruby 注音都是嵌套结构，
      // 用非贪婪正则会在第一个 </span> 处提前截断，把内层文本当成正文。
      var tokens = [];
      var spans = ttmlChildSpans(body);
      for (var si = 0; si < spans.length; si++) {
        var sp = spans[si];
        var sRole = ttmlAttr(sp.head, 'ttm:role') || ttmlAttr(sp.head, 'itunes:role') || '';
        var at = -1;
        if (!/^x-/.test(sRole)) {                 // 翻译 / 音译 / 背景人声都不进正文
          var sText = ttmlUnescape(ttmlStripRuby(sp.inner)).replace(/^ +| +$/g, '');
          if (sText) {
            tokens.push({ text: sText, begin: ttmlMs(ttmlAttr(sp.head, 'begin')), end: ttmlMs(ttmlAttr(sp.head, 'end')) });
            at = tokens.length - 1;
          }
        }
        // 这个 span 之后到下一个 span 之间的裸空白，补到它自己的尾巴上
        var gap = sp.gapAfter;
        if (at >= 0 && gap && !/[^\s]/.test(ttmlUnescape(gap)) && !/ $/.test(tokens[at].text)) {
          tokens[at].text += ' ';
        }
      }

      var lineText;
      if (!tokens.length) {
        // p 里有 span 但全被过滤，说明这行只有背景人声或翻译，不该单独成行
        if (spans.length) continue;
        lineText = ttmlUnescape(body).replace(/^ +| +$/g, '');
        if (!lineText) continue;
        tokens = [{ text: lineText, begin: null, end: null }];
      } else {
        lineText = tokens.map(function (t) { return t.text; }).join('').replace(/^ +| +$/g, '');
      }
      rows.push({ begin: begin, end: end, text: lineText, tokens: tokens });
    }
    if (!rows.length) {
      // 少数曲目只给 div 行，没有 p，也就没有词级时间
      var dre = /<div\b([^>]*)>([\s\S]*?)<\/div>/g;
      var dm;
      while ((dm = dre.exec(ttml))) {
        var dBegin = ttmlMs(ttmlAttr(dm[1] || '', 'begin'));
        var dText = ttmlUnescape(dm[2]).replace(/^ +| +$/g, '');
        if (dBegin == null || !dText) continue;
        rows.push({ begin: dBegin, end: null, text: dText, tokens: [{ text: dText, begin: null, end: null }] });
      }
    }
    if (!rows.length) return { lrc: '', yrc: '' };

    var lrcOut = [];
    var yrcOut = [];
    var wordLevel = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var next = rows[i + 1];
      var lineEnd = row.end != null ? row.end : (next ? next.begin : row.begin + 4000);
      if (lineEnd <= row.begin) lineEnd = next ? Math.max(next.begin, row.begin + 1000) : row.begin + 4000;
      lrcOut.push('[' + lrcStampFromMs(row.begin) + ']' + row.text);

      var timed = row.tokens.filter(function (t) { return t.begin != null; });
      if (!timed.length || timed.length !== row.tokens.length) {
        continue;   // 这行没有完整词级时间，交给整曲判断
      }
      wordLevel++;
      var cells = [];
      for (var k = 0; k < row.tokens.length; k++) {
        var tk = row.tokens[k];
        var tEnd = tk.end != null ? tk.end : (k + 1 < row.tokens.length ? row.tokens[k + 1].begin : lineEnd);
        if (tEnd == null || tEnd <= tk.begin) tEnd = Math.max(tk.begin + 120, (k + 1 < row.tokens.length ? row.tokens[k + 1].begin || tk.begin + 200 : lineEnd));
        // 宿主解析的是「(start,dur)文本」：括号给这段的时间，括号后的文字归它
        cells.push('(' + tk.begin + ',' + (tEnd - tk.begin) + ')' + tk.text.replace(/\(/g, '（').replace(/\)/g, '）'));
      }
      yrcOut.push('[' + row.begin + ',' + (lineEnd - row.begin) + ']' + cells.join(''));
    }

    return {
      lrc: lrcOut.join('\n'),
      // 至少一半的行带词级时间才算逐字可用，零星几行不值得降级整曲
      yrc: wordLevel >= 2 && wordLevel * 2 >= rows.length ? yrcOut.join('\n') : '',
    };
  }

  function lrcStampFromMs(ms) {
    if (!isFinite(ms) || ms < 0) return '00:00.00';
    var cs = Math.round(ms / 10);
    var mm = Math.floor(cs / 6000);
    var ss = cs % 6000;
    var secText = (ss / 100).toFixed(2);
    if (ss < 1000) secText = '0' + secText;
    return (mm < 10 ? '0' + mm : String(mm)) + ':' + secText;
  }

  // ---- API ----------------------------------------------------------------

  /** 资料库列表的统一兜底：没有权限 / 临时失败都返回空数组，日志由 api() 负责只提示一次 */
  // ---- 「喜欢」状态 ----
  // Apple 的评分是逐条的，但 GET /v1/me/ratings/songs?ids= 能一次问一批
  // （不带 ids 时它回 "No ids supplied"，说明这个批量口是开的），
  // 只返回真正打过分的曲目：value 1 = 喜欢，-1 = 不喜欢。
  var ratingCache = {};        // id -> { v: 1 | -1 | 0, at }
  // Apple 的评分是按资源类型分的，而且不是每种都开：实测 /v1/me/ratings/songs
  // 整族回 40008「Ratings not allowed for resource type 'songs'」，
  // 所以两种类型各探一次，被拒的这个进程内不再碰。
  var ratingDenied = { 'library-songs': false, songs: false };
  // Apple 侧 3 秒内就落到接口上，缓存留 20 秒足够吸收重复请求，
  // 又不会让星停在旧状态好几分钟。
  var RATING_TTL_MS = 8 * 1000;
  var RATING_BATCH = 100;

  /** 这次评分读失败是不是「这个账号/这个资源类型根本没有评分」这类不可恢复的结论。
   *  4.9.5：以前只认 message 前缀 'HTTP 400'，而 40015 会被包成 code=unsupported
   *  的中文消息，判死失败 → 每开一页都再撞一次。 */
  function rateUnavailable(e) {
    if (!e) return false;
    if (e.code === 'unsupported' || e.noRetry) return true;
    var st = Number(e.status || 0);
    if (st >= 400 && st < 500 && st !== 429) return true;
    var t = String(e.message || '') + ' ' + String(e.body || '');
    return /HTTP 40[0134]\b|4001[0-9]|4000[78]|not allowed|CloudLibrary|没有资料库权限/i.test(t);
  }

  async function ratingsFor(rows) {
    var ids = [];
    var seen = {};
    for (var i = 0; i < (rows || []).length; i++) {
      var id = keyOf(rows[i]);
      if (id && !seen[id]) { seen[id] = 1; ids.push(id); }
    }
    if (!ids.length || !hasSession()) return {};
    // 4.9.5：这个账号的评分入口整族关着（写不让写、读也回同一类 400）时，
    // 读这一跳每次都要白等 0.5~1.1 秒（真机实测 /v1/me/ratings/songs 一次 499~1115ms，
    // 回 40015 被包成「没有资料库权限」，所以旧判断认不出来）。既然写侧已经判死，
    // 读侧也直接跳过，只问「喜爱歌曲」。
    if (ratingsClosed()) return {};
    var now = Date.now();
    // 资料库曲目（i.xxx）走 library-songs，目录曲目走 songs，两边分别探
    var groups = { 'library-songs': [], songs: [] };
    for (var j = 0; j < ids.length; j++) {
      var hit = ratingCache[ids[j]];
      if (hit && now - hit.at < RATING_TTL_MS) continue;
      groups[/^i\./.test(ids[j]) ? 'library-songs' : 'songs'].push(ids[j]);
    }
    var kinds = ['library-songs', 'songs'];
    for (var g = 0; g < kinds.length; g++) {
      var kind = kinds[g];
      var todo = groups[kind];
      if (!todo.length || ratingDenied[kind]) continue;
      for (var k = 0; k < todo.length; k += RATING_BATCH) {
        var batch = todo.slice(k, k + RATING_BATCH);
        try {
          var json = await api('/v1/me/ratings/' + kind, { quiet: true, query: { ids: batch.join(',') } });
          dataList(json).forEach(function (r) {
            var rid = r && String(r.id);
            var v = r && r.attributes ? r.attributes.value : null;
            if (rid) ratingCache[rid] = { v: v === 1 ? 1 : -1, at: now };
          });
          // 没返回的就是没打过分，也记下来，免得每次刷新都重问
          for (var m = 0; m < batch.length; m++) {
            if (!ratingCache[batch[m]]) ratingCache[batch[m]] = { v: 0, at: now };
          }
        } catch (e) {
          // 400 说明这个类型 Apple 根本不支持评分，标记后不再问；
          // 网络问题就这次停手，下次刷新再试。
          // 4.9.5：苹果的 40015 会被请求层包成「当前账号没有资料库权限」（code=unsupported），
          // 以前只认 message 以 'HTTP 400' 开头的写法，于是这条永远判不了死，
          // 每开一个歌单/专辑就再白等一次。现在三类都算「这个账号没有评分入口」，
          // 并且落盘记住（ratingsClose），重启后也不再撞。
          var emsg = String((e && e.message) || '');
          if (rateUnavailable(e)) {
            ratingDenied[kind] = true;
            if (kind === 'songs') ratingsClose();
          } else if (!emsg) { /* 什么都没带：当作网络抖动，下次再试 */ }
          break;
        }
      }
    }
    var out = {};
    for (var n = 0; n < ids.length; n++) {
      var rec = ratingCache[ids[n]];
      if (rec && rec.v) out[ids[n]] = rec.v;
    }
    return out;
  }

  // 评分接口被 Apple 关掉时的后路：iOS 17 起在 Apple Music 里点心，
  // 歌会自动进资料库里的「喜爱歌曲」播放列表，取它的曲目就是喜欢集合。
  var likedLogged = false;
  var favCache = null;
  var libLibCache = {};   // 目录 id -> 资料库曲目 id
  // 3.1.0：8 秒 → 3 秒。这份集合是「星」的唯一真源，官方 App / 别的设备改动要尽快反应；
  // 过期后不是同步等，而是先给手上这份、后台换新（favoritePlaylist 本来就这么写），
  // 所以调小只增加「后台多问一次」，不增加用户等待。再叠一道 1.2 秒的最小间隔，
  // 宿主一屏里连问十几次也只发一条。
  var FAV_TTL_MS = 2000;
  var FAV_REFRESH_MIN_MS = 1200;
  var favKickAt = 0;

  async function favoriteIds() {
    var info = await favoritePlaylist();
    return info ? info.ids : null;
  }

  /** 「喜爱歌曲」歌单本身：{ id, ids, catToLib } 或 null
   *  ids 里同时放资料库曲目 id（i.xxx）和目录 id（纯数字），判断「在不在」才不会两边对不上。 */
  // 1.6.6 提速：「喜爱歌曲」的曲目列表要一跳 0.7 秒，冷启动时先用手上落盘的那份，
  // 后台再刷新；喜欢状态晚一两秒对齐没关系，等它反而每次开歌单都白等。
  var FAV_PERSIST_TTL_MS = 15 * 60 * 1000;
  var favPersistLoaded = false;
  function favPersistKey() { return 'am-fav-info:' + SESSION_SLOT + ':' + acctId(); }
  function favLoadSaved() {
    if (favPersistLoaded) return;
    favPersistLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(favPersistKey(), 'null'));
      if (saved && saved.info && saved.info.sf && saved.info.sf !== sfNowSync()) return;   // 换区了：旧 id 不能用
      if (saved && saved.info && Date.now() - (saved.at || 0) < FAV_PERSIST_TTL_MS) {
        favCache = { at: 0, info: saved.info };   // at=0：内存视为过期，下面会顺手刷新
      }
    } catch (e) { /* 存坏了就当没有 */ }
  }
  function favSave(info) {
    try {
      if (!info) return;
      coda.storage.set(favPersistKey(), JSON.stringify({
        at: Date.now(),
        info: { id: info.id, ids: info.ids, catToLib: info.catToLib, total: info.total,
          isrcs: info.isrcs, fps: info.fps, sf: info.sf },
      }));
    } catch (e) { /* 落盘失败不影响本次会话 */ }
  }

  /** 1.5.2：「喜爱歌曲」的 id 和首数只用于给音乐库卡片定位/显示，
   *  落盘那份（换区/换号会写新的）就够用，没必要进一次音乐库先等一轮网络。
   *  读不到才走真正的读接口。 */
  function favSummaryPersisted() {
    try {
      var saved = JSON.parse(coda.storage.get(favPersistKey(), 'null'));
      var info = saved && saved.info;
      if (!info || !info.id) return null;
      if (Date.now() - (saved.at || 0) > 12 * 60 * 60 * 1000) return null;
      return { id: String(info.id), total: typeof info.total === 'number' ? info.total : 0, rows: [] };
    } catch (e) { return null; }
  }

  /** 3.1.0：后台刷新只做「该做且做得起」的那一次。
   *  - 限流冷却里、刚被 40015 挡回来的，发了也是白发，直接省掉；
   *  - 1.2 秒内连着问十几次（宿主一屏会问很多次），只发第一条。 */
  function favKick() {
    var now = Date.now();
    if (now - favKickAt < FAV_REFRESH_MIN_MS) return;
    if (throttleUntil && now < throttleUntil) return;
    if (cloudLibraryDenied && now - (cloudLibraryDeniedAt || 0) < 45 * 1000) return;
    if (favInflight) return;
    favKickAt = now;
    refreshFavorite(false).catch(function () { });
  }

  async function favoritePlaylist(create) {
    favLoadSaved();
    // 2.2.2：手上有这份集合就先给，别等网络。星星、歌单页、翻页都走这里。
    // 3.1.0：过期不再同步重拉（翻页、切列表全卡在这一跳），先给旧的、后台换新。
    if (favCache && favCache.info && !create) {
      if (Date.now() - favCache.at > FAV_TTL_MS) favKick();
      return favCache.info;
    }
    if (favCache && Date.now() - favCache.at < FAV_TTL_MS && (favCache.info || !create)) return favCache.info;
    // 有落盘的旧数据：先给旧的，刷新放后台（create 是写路径，不能用旧的）
    if (favCache && favCache.at === 0 && favCache.info && !create) {
      var staleFav = favCache.info;
      favKick();
      return staleFav;
    }
    return refreshFavorite(create);
  }

  var favInflight = null;
  function refreshFavorite(create) {
    if (favInflight) return favInflight;
    favInflight = refreshFavoriteOnce(create);
    favInflight.then(function () { favInflight = null; }, function () { favInflight = null; });
    return favInflight;
  }

  async function refreshFavoriteOnce(create) {
    try {
      // 1.5.7：这份列表和资料库歌单索引共用一次请求（libPlRows 自带 8 秒缓存 + 在途合并），
      // 原来这里自己再分页拉一遍，打开任一歌单都要多花 0.6 秒。
      var rows = await libPlRows();
      var target = null;
      for (var i = 0; i < rows.length; i++) {
        var at0 = rows[i].attributes || {};
        var nm = at0.name || '';
        var tags = at0.tags || [];
        // 网页端认的是 tags 里有 favorited，这比名字可靠：歌单名各语言各叫法，
        // 用户还能自己改名，改完名字匹配就断了，tags 不会。
        if (tags && tags.indexOf('favorited') >= 0) { target = rows[i]; break; }
        if (/favourite|favorite|favorites|liked|喜爱|喜欢|最愛|最爱|收藏/i.test(nm)) { target = rows[i]; break; }
      }
      if (!target && create) {
        // 账号里根本没有这个歌单（新账号一笔收藏都没有时就是这样）：自己建一个私有的。
        // 收藏才有地方落，总比点一下星就弹「当前音乐平台暂不支持此功能」强。
        try {
          var made = await api('/v1/me/library/playlists', {
            method: 'POST',
            body: { attributes: { name: '喜爱歌曲', isPublic: false, description: 'Coda 收藏的歌曲' } },
          });
          target = dataList(made)[0] || null;
          if (target) coda.log.info('AM 收藏：新建「喜爱歌曲」歌单 ' + target.id);
        } catch (e) {
          lgWarn('AM 收藏：新建歌单失败', e && e.code, e && e.message);
        }
      }
      if (!target) {
        // 2.2.5：资料库这轮读挂了（换区 / 40015 / 限流）不代表收藏被清空。
        // 手上有非空结果就继续用，并把时间戳往回拨 5 秒，5 秒后再试一次。
        if (favCache && favCache.info && favCache.info.total) {
          favCache = { at: Date.now() - FAV_TTL_MS + 5000, info: favCache.info };
          return favCache.info;
        }
        favCache = { at: Date.now(), info: null };
        return null;
      }
      var ids = {};
      var catToLib = {};
      var metaFav = {};
      var tracks2 = await libraryPlaylistTracks(target.id, null, metaFav);
      var isrcs = {}, fps = {}, sfNow = sfNowSync();
      for (var t = 0; t < tracks2.length; t++) {
        var tr = tracks2[t];
        var libId = String(tr.id);
        var at = tr.attributes || {};
        var catId = String((at.playParams && at.playParams.catalogId) || at.catalogId || '');
        ids[libId] = 1;
        if (catId) ids[catId] = 1;
        if (/^i\./.test(libId)) catToLib[libId] = libId;
        if (catId) catToLib[catId] = libId;
        // 1.7.0：这份列表是全插件最权威的「我收藏了什么」，顺手记下每条的
        // isrc → 当前区服目录 id，以及「歌名|艺人」指纹，跨区判定全靠它。
        var tIsrc = realIsrc(at.isrc);
        if (tIsrc) isrcs[tIsrc] = 1;   // 只收 isrc；id 属于哪个区服不知道，不能拿来写对照表
        var tFp = localSongFp({ title: at.name, artists: relArtists(tr), durationMs: at.durationInMillis });
        if (tFp) fps[tFp] = 1;
      }
      // 第一次进这个区：把收藏里的 isrc 一次问齐本区 id，否则星全灭
      try { await isrcCatResolveBatch(Object.keys(isrcs), sfNow); } catch (e) { }
      favCache = { at: Date.now(), info: {
        id: String(target.id), ids: ids, catToLib: catToLib, isrcs: isrcs, fps: fps, sf: sfNow,
        total: typeof metaFav.total === 'number' ? metaFav.total : (tracks2.length || 0),
        // 1.9.2：曲目原始行一起留着。以前 getLikedSongs 拿到 id 后还要再拉一遍 /tracks
        // （实测 1.3~1.5 秒），现在直接复用这一次的结果。
        rows: tracks2, rowsAt: Date.now(),
      } };
      favSave(favCache.info);
      return favCache.info;
    } catch (e) {
      if (Date.now() - favWarnAt > 60 * 1000) {
        favWarnAt = Date.now();
        lgWarn('AM 收藏：读 / 建收藏歌单失败 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
      } else {
        coda.log.info('AM 收藏：仍读不到 ' + (e && e.message));
      }
      favCache = { at: Date.now(), info: null };
      return null;
    }
  }

  /** 把歌加进 / 移出「喜爱歌曲」歌单——评分接口在 Apple 侧 unavailable，这里是唯一能写的喜欢载体 */
  /** 把宿主回传的曲目 id 归成 Apple 能写的形式：{ id, type }
   *  - `i.xxx`：资料库曲目
   *  - 负数 / 超过 int32 的整数：iTunes 时代留下的资料库曲目 id，本身就是 library id
   *  - 纯正整数：目录曲目
   */
  function writableRef(raw) {
    var v = String(raw == null ? '' : raw).trim();
    if (!v) return null;
    if (/^i\.[A-Za-z0-9._-]+$/.test(v)) return { id: v, type: 'library-songs' };
    if (/^-?\d+$/.test(v)) {
      var n = Number(v);
      if (n < 0 || n > 2147483647) return { id: v, type: 'library-songs' };
      return { id: v, type: 'songs' };
    }
    return null;
  }

  /** 由目录 id 换出资料库曲目 id：PUT /v1/me/library 会把它加进资料库并回带 id。
   *  评分接口只认资料库 id，这一步是目录曲目想「喜欢」的必经换乘。 */

  /** 正式喜欢 / 取消喜欢：PUT 或 DELETE /v1/me/ratings/songs/{library-id}
   *  Apple Music App 里那颗星的开关就是它，「喜爱歌曲」歌单会自己跟着变。 */
  /** 按歌名在资料库里找真正的 library id。评分只吃 library id，
   *  而「加进资料库」的响应经常是 204 不回 id，所以用资料库搜索补一条路。 */
  async function libraryIdBySearch(s) {
    var title = (s && (s.title || s.name)) || '';
    if (!title) return '';
    var artists = s && s.artists;
    if (Array.isArray(artists)) artists = artists.map(function (a) { return (a && a.name) || ''; }).join(' ');
    var term = String(title) + (artists ? ' ' + String(artists) : '');
    try {
      var r = await api('/v1/me/library/search', {
        quiet: true,
        query: { term: term, types: 'library-songs', limit: '5' },
      });
      var block = r && r.results && r.results['library-songs'];
      var rows = (block && block.data) || [];
      // 1.8.2：键统一走「繁简归一 + 全角折叠 + 去版本词 + 假名/谚文保留」，
      // 繁体标题、带 (Remastered) 的外语标题、Café/Cafe 这类重音差异才认得上。
      var wantKey = relayTitleKey(title);
      var looseLib = '';
      for (var i = 0; i < rows.length; i++) {
        var key = relayTitleKey((rows[i].attributes && rows[i].attributes.name) || '');
        if (!wantKey || !key) continue;
        if (key === wantKey) return String(rows[i].id);
        if (!looseLib && (key.indexOf(wantKey) >= 0 || wantKey.indexOf(key) >= 0)) looseLib = String(rows[i].id);
      }
      if (looseLib) return looseLib;
      if (rows[0]) return String(rows[0].id);
    } catch (e) {
      lgWarn('AM 收藏：资料库搜索失败 ' + (e && e.message));
    }
    return '';
  }

  /** 目录 id 兜底：宿主只给 i.xxx、资料库条目的 playParams 又没带 catalogId 时，
   *  按「歌名 + 歌手」去目录搜一次，只认同名同歌手的那条，认不准就返回空，绝不乱写。 */
  async function catalogIdBySearch(s) {
    var title = String((s && (s.title || s.name)) || '').trim();
    if (!title) return '';
    var artists = s && s.artists;
    if (Array.isArray(artists)) artists = artists.map(function (a) { return (a && a.name) || ''; }).join(' ');
    var an = String(artists || '').trim();
    try {
      var sf = await storefront();
      var json = await api('/v1/catalog/' + sf + '/search', {
        quiet: true,
        query: { term: (title + (an ? ' ' + an : '')).slice(0, 120), types: 'songs', limit: '8' },
      });
      var block = json && json.results && json.results.songs;
      var rows = (block && block.data) || [];
      // 1.8.2：标题/艺人都用接力那套归一（繁简、全角、版本词、括号、重音、假名/谚文），
      // 以前只做「繁简 + 小写」，带 (Remastered)/(TVサイズ)、Café 这类差一个字就漏认。
      var wantKey = relayTitleKey(title);
      var wantArtists = relayArtistKeys(an ? [an] : []);
      var loose = '';
      for (var i = 0; i < rows.length; i++) {
        var a = rows[i].attributes || {};
        var key = relayTitleKey(a.name);
        if (!wantKey || !key || key !== wantKey) continue;
        var theirs = relayArtistKeys([String(a.artistName || '')]);
        if (wantArtists.length && !relayArtistHit(wantArtists, theirs)) {
          if (!loose) loose = String(rows[i].id);
          continue;
        }
        return String(rows[i].id);
      }
      return loose;
    } catch (e) {
      return '';
    }
  }

  /** 1.7.0 跨区换算：当前区服不认这只目录 id 时（换区后旧 id 会 404 /
   *  「not of type」），按 isrc 先在本区目录里认回本区 id，认不到再按歌名搜。
   *  返回 '' 表示换算不出来，调用方照旧报错，不硬写。 */
  async function catalogIdCrossRegion(s, badCat) {
    var sf = '';
    try { sf = await storefront(); } catch (e) { sf = ''; }
    if (!sf) return '';
    var isrc = realIsrc(s && s.isrc) || '';
    var names = [], list = (s && s.artists) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name) names.push(list[i].name);
      else if (typeof list[i] === 'string') names.push(list[i]);
    }
    var wantAr = relayArtistKeys(names);
    if (isrc) {
      try {
        var j = await api('/v1/catalog/' + sf + '/songs', {
          quiet: true,
          timeout: 4000,
          query: { 'filter[isrc]': isrc, limit: '4' },
        });
        var rows = dataList(j);
        for (var r = 0; r < rows.length; r++) {
          var at = rows[r].attributes || {};
          if (realIsrc(at.isrc) !== isrc) continue;
          var theirs = relayArtistKeys([String(at.artistName || '')]);
          if (wantAr.length && theirs.length && !relayArtistHit(wantAr, theirs)) continue;
          var cat = String(rows[r].id || '');
          if (/^\d+$/.test(cat) && cat !== String(badCat || '')) {
            isrcCatLearn(isrc, sf, cat);
            return cat;
          }
        }
      } catch (e) { }
    }
    var by = '';
    try { by = await catalogIdBySearch(s); } catch (e) { by = ''; }
    if (by && by !== String(badCat || '')) {
      if (isrc) { try { isrcCatLearn(isrc, sf, by); } catch (e) { } }
      return by;
    }
    return '';
  }

  /** 1.5.4 歌单兜底：只有名字、没有目录 id 时去目录搜一次。
   *  只认「名字完全一致」的歌单（去掉空格和大小写差异），认不准就返回空，
   *  绝不拿同名歌单去收藏/取消收藏别人的歌单。 */
  var plTitleLookup = {};
  async function catalogPlaylistByTitle(title) {
    var t = String(title || '').trim();
    if (!t || t.length > 80) return '';
    if (plTitleLookup[t] != null) return plTitleLookup[t];
    var found = '';
    try {
      var sf = await storefront();
      var json = await api('/v1/catalog/' + sf + '/search', {
        quiet: true,
        timeout: 8000,
        query: { term: t.slice(0, 120), types: 'playlists', limit: '10' },
      });
      var block = json && json.results && json.results.playlists;
      var rows = (block && block.data) || [];
      var want = relayToSimplified(t).replace(/\s+/g, '').toLowerCase();
      for (var i = 0; i < rows.length; i++) {
        var nm = relayToSimplified(String((rows[i].attributes || {}).name || '')).replace(/\s+/g, '').toLowerCase();
        if (nm && nm === want) { found = String(rows[i].id); break; }
      }
    } catch (e) {
      lgWarn('AM 歌单收藏：按歌单名认目录 id 失败 ' + t + ' ' + (e && e.message));
      return '';   // 网络失败不写缓存，下次还能再试
    }
    if (found) plTitleLookup[t] = found;   // 1.8.1：没认出来就别写缓存，否则整会话都不再重试
    return found;
  }

  /** 1.3.5 写完之后回头问一次服务器，确认这次评分真的落地。
   *  Apple 偶尔会静默丢弃（回 2xx 但状态不变），也可能是另一台设备又把它写回去；
   *  自己确认一遍，比对宿主干等更靠谱。 */
  async function ratingNow(cat) {
    try {
      var j = await api('/v1/me/ratings/songs/' + encodeURIComponent(cat), { quiet: true });
      // 200 + data:[] 等于「这首歌没有评分」。原来只看状态码，取消喜欢后回读永远是
      // 「已确认」，星就被硬按亮了。必须看内容。
      return dataList(j).length > 0;
    } catch (e) {
      if (e && String(e.message) === 'HTTP 404') return false;
      return null;   // 问不出来就不下结论
    }
  }

  async function rateSong(libId, on) {
    var p = '/v1/me/ratings/songs/' + encodeURIComponent(libId);
    if (on) {
      // Apple 要 JSON:API 形状；直接发 {"value":1} 真机回的是 40007 Invalid Request Body。
      // 三种写法按可能性依次试，谁通行用谁。
      var bodies = [
        { type: 'rating', attributes: { value: 1 } },
        { data: [{ id: libId, type: 'ratings', attributes: { value: 1 } }] },
        { attributes: { value: 1 } },
        { value: 1 },
      ];
      var lastErr = null;
      for (var b = 0; b < bodies.length; b++) {
        try {
          await api(p, { method: 'PUT', body: bodies[b], quiet: b < bodies.length - 1 });
          return;
        } catch (e) {
          lastErr = e;
          lgWarn('AM 收藏：评分 body#' + (b + 1) + ' 被拒 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
        }
      }
      throw lastErr || coda.sources.error('network', '评分失败');
    }
    else {
      try {
        await api(p, { method: 'DELETE', quiet: true });
      } catch (e) {
        // 本来就没评过分，DELETE 回 404 属于正常结果，别让宿主把星回滚了
        if (!(e && String(e.message) === 'HTTP 404')) throw e;
      }
    }
  }

  /** 收藏状态一变，歌单的曲目数就得跟着变。
   *  音乐库卡片的数量走 countCache（10 分钟），不主动调的话要等缓存过期才刷新，
   *  所以先把「喜爱歌曲」那条按 ±1 改掉，下一次渲染就是对的。
   *  3.1.0：不再把整份收藏集合丢掉。以前一首歌点星就把 favCache/落盘一起作废，
   *  宿主紧接着重问 getLikedSongs 就要重新拉一遍「喜爱歌曲」（真机 0.6~1.2 秒、长歌单还要翻页），
   *  点一下星要等一秒才亮。现在把这一条就地打进集合里（ids / isrc / 指纹 / 首数），
   *  「行」那部分仍靠 pendingFill / unlikedFilter 补正，重问是 0 请求。 */
  function afterLikeWrite(liked, cat, isrc, fp) {
    countDirty = true;    // 下次进音乐库把曲目数重新拉一遍，别拿 10 分钟的旧值
    ratingCache = {};     // 星星状态也会变，别让 5 分钟的评分缓存把星标按住
    songCache = {};
    songCacheAt = 0;
    // 1.7.0：喜欢列表的 10 分钟快照要作废，否则重启后拿旧快照会把刚点的星顶回去。
    // 3.1.0：只在内存集合缺失时才清落盘（有集合就靠它自己带着新状态重新落盘）。
    var info = favCache && favCache.info;
    var key = String(cat || '');
    if (!info || !key) {
      favCache = null;
      try { coda.storage.set(favPersistKey(), 'null'); } catch (e) { }
      try { coda.storage.set(likedPersistKey(), 'null'); } catch (e) { }
      return;
    }
    if (liked) {
      info.ids[key] = 1;
      if (isrc) info.isrcs[isrc] = 1;
      if (fp) info.fps[fp] = 1;
    } else {
      delete info.ids[key];
      if (isrc) delete info.isrcs[isrc];
      if (fp) delete info.fps[fp];
    }
    // 首数（info.total）故意不动：它是「服务器上那份」的条数，下一步确认就是拿
    // limit=1 的 meta.total 跟它比，比它大了才算真落地；先改就没法比了。
    // 界面上「N 首喜欢」用的是列表长度（列表由 pendingFill 补齐），不受影响。
    favCache.at = Date.now();     // 刚打过补丁，算「新鲜」，别立刻又去重拉
    favSave(info);
    // 「行」不动：加的那首由 pendingFill 补、取消的那首由 unlikedFilter 剔，
    // 下一次 getLikedSongs 直接用这份缓存重建，0 请求。
  }

  /** 资料库歌单的曲目必须走 /tracks 子资源。
   *  `include=tracks` 在资料库歌单上要么被 40004（limit 不允许）打回，
   *  要么只回一小段关系，导致「喜爱歌曲」读出来的集合是残缺的——
   *  这是收藏状态忽亮忽灭的根子之一。子资源还能给 meta.total 做完整性校验。 */
  async function libraryPlaylistTracks(plId, maxTracks, metaOut) {
    var base = '/v1/me/library/playlists/' + plId;
    var json = await api(base + '/tracks', { quiet: true, query: { limit: '100' } });
    var head = dataList(json);
    var total = json && json.meta && json.meta.total;
    if (metaOut && typeof total === 'number') metaOut.total = total;   // 1.5.7：曲目数顺手带出来，省一次 limit=1 往返
    if (head.length < 100 || typeof total !== 'number' || head.length >= total) {
      return maxTracks ? head.slice(0, maxTracks) : head;
    }
    // 1.9.2：要翻页时并发取，不再一页一页串着等（长歌单能省一半以上），上限仍按原来的 1200 收
    var cap = 1200;
    if (maxTracks) cap = Math.min(cap, maxTracks);
    var rows = await tracksPagesParallel(base, head, total, cap);
    return maxTracks ? rows.slice(0, maxTracks) : rows;
  }

  /** Apple 现在的「喜欢」写在 /v1/me/favorites：POST 加入、DELETE 移除。
   *  老写法 PUT /v1/me/ratings/songs 已被服务端关掉
   *  （回 "Ratings not allowed for resource type 'songs'"），
   *  而且 favorites 只认目录 id——资料库 id（i.xxx）会回 "Id provided is not of type: 'songs'"。*/
  async function favoritesWrite(cat, on, info) {
    if (!/^\d+$/.test(String(cat || ''))) throw coda.sources.error('unsupported', '缺少目录 id，喜欢写不进去');
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        await api('/v1/me/favorites', {
          method: on ? 'POST' : 'DELETE',
          query: { 'ids[songs]': String(cat) },
          quiet: true,
        });
        return;
      } catch (e) {
        var st = Number((e && (e.status || String(e.message || '').replace(/\D/g, ''))) || 0);
        // 3.7.1：内容区与账号区不一致时（内容区港区 / 账号国区），拿别区目录 id 写
        // /v1/me/favorites 必然回 404——这个接口只认账号区服的 id。补写本来就是「尽力而为」，
        // tolerant 调用方不要把它当失败往上抛，也别每次点星刷一条警告。
        if (on && st === 404 && info && info.tolerant) { info.missing = true; return; }
        // 502 这类是 Apple 网关自己在抖（实测偶发过一次），而「加入收藏 / 取消收藏」重复
        // 执行没有副作用，隔 400ms 再试一次；4xx 说明真的不允许，不重试。
        // 本来就没收藏过，DELETE 回 404 属于正常结果（有账号是只写评分不写收藏的）
        if (!on && st === 404) { if (info) info.missing = true; return; }
        // 1.5.4：取消收藏时 Apple 有时回 400 "Not Found"/"Invalid Id"（状态本来就没设成收藏，
        // 或该账号只认评分），和 404 一样属于「已经是不收藏状态」，不能把它当失败往上抛，
        // 否则宿主那边会显示「取消收藏失败」，而服务器其实早就是未收藏了。
        if (!on && (st === 400 || st === 409)) { if (info) info.missing = true; return; }
        if (attempt === 0 && st >= 500) { await sleepMs(400); continue; }
        throw e;
      }
    }
  }

  /** 原生「喜欢」= 目录 id 上的评分：PUT 打 1、DELETE 清掉。
   *  必须是目录 id（纯数字），资料库 id（i.xxx）会被回
   *  "Ratings not allowed for resource type 'songs'"。
   *  实测：PUT 回 200 后 0.7 秒进「喜爱歌曲」，DELETE 回 204 后 0.9 秒移出。 */
  async function ratingsWrite(cat, on, info) {
    var p = '/v1/me/ratings/songs/' + encodeURIComponent(cat);
    if (on) {
      await api(p, { method: 'PUT', body: { type: 'rating', attributes: { value: 1 } }, quiet: true });
      return;
    }
    try { await api(p, { method: 'DELETE', quiet: true }); }
    catch (e) {
      // 本来就没评过分，DELETE 回 404 属于正常结果。
      // 但 1.7.0 起要把这事记下来：换区后「别区的 id」也是 404，
      // 那时并不是「没收藏」，而是这支 id 在当前区服根本不存在。
      if (!(e && String(e.message) === 'HTTP 404')) throw e;
      if (info) info.missing = true;
    }
  }

  /** 只认目录 id：宿主给的是 i.xxx 时，去资料库单曲里翻 playParams.catalogId */
  // 1.5.4：资料库 id → 目录 id 的记忆表。song() 把资料库曲目里现成的 playParams.catalogId
  // 记下来，宿主拿 i.xxx 来点收藏时就能立刻换算，不用再打 /library/songs/i.xxx。
  // 实测弱网下一次这样的单曲查询要 10.8 秒，宿主等不住就把这次点击丢掉了——这就是
  // 「点了星没反应 / 加不进喜爱歌曲」最容易复现的一条路。
  var catIdMemo = null;
  var catMemoDirty = false;
  function catMemo() {
    if (!catIdMemo) {
      try { catIdMemo = JSON.parse(coda.storage.get('am-cat-id-map', '{}')) || {}; } catch (e) { catIdMemo = {}; }
    }
    return catIdMemo;
  }
  function catIdRemember(libId, cat) {
    var k = String(libId || ''), c = String(cat || '');
    if (!/^i\./.test(k) && !/^-\d+$/.test(k)) return;
    if (!/^\d+$/.test(c)) return;
    var m = catMemo();
    if (m[k] === c) return;
    m[k] = c;
    catMemoDirty = true;
  }
  function catIdFromMemo(libId) {
    var m = catMemo();
    var c = m[String(libId || '')];
    return c && /^\d+$/.test(String(c)) ? String(c) : '';
  }

  async function catalogIdFor(s) {
    var id = keyOf(s);
    var cat = catalogIdOf(s) || (/^\d+$/.test(id) ? id : '');
    if (cat) return String(cat);
    if (/^i\./.test(id) || /^-\d+$/.test(id)) {
      var memo = catIdFromMemo(id);
      if (memo) return memo;
      try {
        // 4 秒还拿不到就别让宿主干等：下面还有按歌名认的路，收藏本身可以晚一点落地
        var one = await api('/v1/me/library/songs/' + encodeURIComponent(id), { quiet: true, timeout: 4000 });
        var row = dataList(one)[0] || {};
        var c = String((((row.attributes || {}).playParams) || {}).catalogId || '');
        if (/^\d+$/.test(c)) { catIdRemember(id, c); return c; }
      } catch (e) { /* 拿不到就交给上层兜底 */ }
      // 被告知过就别再问第二次（没有目录 id 的老曲目只有这一个来源）
      var memo0 = catIdFromMemo(id);
      if (memo0) return memo0;
    }
    // 资料库详情也没带目录 id：按歌名+歌手回目录认一条，认不到的才交给上层报错
    var bySearch = await catalogIdBySearch(s);
    if (bySearch) {
      lgWarn('AM 收藏：按歌名认回目录 id ' + bySearch);
      return bySearch;
    }
    return '';
  }

  /** 写完回读：Apple 收下请求到「喜爱歌曲」真的变化有 1 秒上下的延迟，
   *  实测加入 1.4 秒、移除 0.7 秒。
   *  3.1.0：取消收藏时本地已知道那条的资料库曲目 id，直接 GET 单条（200=还在 / 404=已移出），
   *  不用每 280ms 重拉一次整表（原来最长 3.2 秒能拉出十来次、每次最多 400 首歌）。 */
  async function favoriteConfirmed(cat, on, budget) {
    budget = budget || 1800;
    var t0 = Date.now();
    var plId = (favCache && favCache.info && favCache.info.id) || '';
    var info0 = favCache && favCache.info;
    // 3.1.0：首选「数一条」——limit=1 只读 meta.total，首数变了就说明落地了。
    // 一次几 KB，替掉原来每 280ms 重拉一整表（最多 400 首、最长 3.2 秒）。
    var baseTotal = (info0 && typeof info0.total === 'number') ? info0.total : -1;
    var countMode = !!plId && baseTotal >= 0;
    var libId = '';
    try {
      libId = (info0 && info0.catToLib && info0.catToLib[String(cat)]) || '';
    } catch (e) { libId = ''; }
    var single = !countMode && !on && !!libId && !!plId;
    var probes = 0;
    var ratingProbes = 0;
    while (Date.now() - t0 < budget) {
      // 3.7.1：先直查评分——它才是这颗星的权威状态，也不受「喜爱歌曲」歌单同步延迟影响。
      // 跨区曲目（内容区港区 / 账号国区）收藏时歌单 total 经常不动，只看歌单会把成功判成失败。
      if (ratingProbes < 2) {
        ratingProbes++;
        var rated = await ratingNow(cat).catch(function () { return null; });
        if (rated === !!on) return Date.now() - t0;
      }
      if (!plId) {
        var info = await favoritePlaylist(false).catch(function () { return null; });
        plId = (info && info.id) || '';
        if (plId && !countMode && info && typeof info.total === 'number') {
          baseTotal = info.total;
          countMode = true;
        }
      }
      if (plId) {
        var has = null;
        if (countMode) {
          // 3.1.0：最多数 3 次。真落地的一次就够，数不到说明这条写入还要等（或正被
          // 别的设备改写），交给 2 秒一轮的集合刷新兜底，别为一次点击多打四五个请求。
          if (probes >= 3) break;
          probes++;
          var cnt = await api('/v1/me/library/playlists/' + plId + '/tracks', {
            quiet: true, query: { limit: '1' },
          }).catch(function () { return null; });
          var tot = cnt && cnt.meta && cnt.meta.total;
          if (typeof tot === 'number') {
            var moved = on ? tot > baseTotal : tot < baseTotal;
            if (moved) {
              if (favCache && favCache.info) favCache.info.total = tot;
              return Date.now() - t0;
            }
          }
        } else if (single) {
          has = await api('/v1/me/library/playlists/' + plId + '/tracks/' + encodeURIComponent(libId), { quiet: true })
            .then(function () { return true; }, function (e) {
              return String((e && e.message) || '') === 'HTTP 404' ? false : null;
            });
        } else {
          var rows = await libraryPlaylistTracks(plId, 400).catch(function () { return null; });
          if (rows) {
            has = rows.some(function (x) {
              var a = x.attributes || {};
              return String(x.id) === String(cat) || String((a.playParams || {}).catalogId || '') === String(cat);
            });
          }
        }
        if (has === !!on) return Date.now() - t0;
      }
      await sleepMs(280);
    }
    return null;
  }

  /** 1.7.0：同一首歌每次点星都记一个新序号。收藏后的「盯 2.4 秒再补写」
   *  必须比对这个序号——用户可能在确认期间又点了一次取消，晚到的补写
   *  会把刚取消的又加回去（实测能稳定复现「取消了自己又亮」）。 */
  var likeSeq = {};
  function likeSeqBump(id) {
    var k = String(id || '');
    if (!k) return 0;
    likeSeq[k] = (likeSeq[k] || 0) + 1;
    return likeSeq[k];
  }
  function likeSeqOf(id) { return likeSeq[String(id || '')] || 0; }
  var favConfirming = 0;
  function favoriteConfirmedGuard(id, cat, liked, budget) {
    // 3.1.0：用户手快连点十下时，别开十条确认探针同时在跑（那是最容易撞 429 的时刻）。
    // 最多同时两个，剩下的交给 2 秒一轮的收藏集合刷新自己去对齐。
    if (favConfirming >= 2) return null;
    favConfirming++;
    var seq = likeSeqBump(id);
    var stale = function () { return likeSeqOf(id) !== seq; };
    // 先等 0.5 秒再开始回读：宿主点完星会立刻重问一次「喜欢列表」，
    // 两边同时拉 /tracks 等于白跑一趟；等它拉完再确认，请求数省一半。
    // 3.1.0：0.7 → 0.5 秒；确认预算默认也收短（调用方给的 1.6 秒）。
    return new Promise(function (resolve) { setTimeout(resolve, 500); }).then(function () {
      return favoriteConfirmed(cat, liked, budget || 1600);
    }).then(function (t) {
      if (stale()) {
        coda.log.info('AM 收藏：确认期间状态又变了，放弃这轮补写 ' + cat);
        return null;
      }
      if (t !== null) {
        coda.log.info('AM 收藏：' + (liked ? 'like ' : 'unlike ') + cat + ' · ' + t + 'ms 后已确认');
        return t;
      }
      // 3.7.1：歌单没动不等于没收藏成功。跨区曲目（内容区港区 / 账号国区）收藏时，
      // 评分已经落地、但「喜爱歌曲」歌单的 total 常常不跟着动；以前这里一律判失败，
      // 还会顺手补写一发 favorites（必 404），最后连星标都被当成「没落地」回退掉。
      // 现在先直查一次评分，评分对了就收工。
      return ratingNow(cat).catch(function () { return null; }).then(function (ratedNow) {
        if (stale()) return null;
        if (ratedNow === !!liked) {
          coda.log.info('AM 收藏：' + (liked ? 'like ' : 'unlike ') + cat +
            ' · 评分已确认（「喜爱歌曲」歌单还没跟上，星标保持不动）');
          return 0;
        }
        lgWarn('AM 收藏：' + (liked ? 'like ' : 'unlike ') + cat + ' · ' +
          Math.round((budget || 1600) / 100) / 10 + ' 秒内没回读到，先保住本地星标，等集合刷新对齐');
        favoritesWrite(cat, liked, { tolerant: true }).then(function () {
          if (stale()) return null;
          return favoriteConfirmed(cat, liked, 1200);
        }).then(function (t2) {
          if (stale() || t2 === null) return;
          coda.log.info('AM 收藏：' + (liked ? 'like ' : 'unlike ') + cat + ' · 补写 favorites 后 ' + t2 + 'ms 确认');
        }).catch(function () { });
        return null;
      });
    }).catch(function () { return null; }).then(function (v) {
      favConfirming = Math.max(0, favConfirming - 1);
      return v;
    });
  }

  // ---- 3.1.0：写入口能力记忆 + 失败补写队列 -------------------------------
  // 真机日志里每个账号都反复撞同一条 400「Ratings not allowed for resource type 'songs'」：
  // Apple 早把 songs 的评分写入口关了，但主路径仍然先试它，每次点星白花一跳。
  // 一次判定为「关掉」之后记住，后续直接走 favorites。
  function ratingModeKey() { return 'am-rating-mode:' + SESSION_SLOT + ':' + acctId(); }
  var ratingClosedMemo = null;
  function ratingsClosed() {
    if (ratingClosedMemo !== null) return ratingClosedMemo;
    try { ratingClosedMemo = coda.storage.get(ratingModeKey(), '') === 'closed'; }
    catch (e) { ratingClosedMemo = false; }
    return ratingClosedMemo;
  }
  function ratingsClose() {
    if (ratingClosedMemo === true) return;
    ratingClosedMemo = true;
    try { coda.storage.set(ratingModeKey(), 'closed'); } catch (e) { }
    lgWarn('AM 收藏：这个账号的评分入口被关着，之后点星和标星都直接走 favorites（每次省一跳）');
  }
  /** 这次失败是「这条路彻底关了」还是「这次不行」 */
  function ratingsVerdict(e) {
    var t = String((e && (e.body || e.message)) || '');
    if (/not allowed|Ratings not allowed|4000[78]|CloudLibrary/i.test(t)) return 'closed';
    return '';
  }
  /** 429 / 5xx / 断网 / 冷却：过一会儿再来一次就会成功的失败 */
  function likeTransient(e) {
    if (!e) return false;
    var st = Number(e.status || 0);
    if (st === 429 || st >= 500) return true;
    var t = String(e.code || '') + ' ' + String(e.body || e.message || '');
    return /network|429|5\d\d|限流|冷却|timeout|超时|断网/i.test(t);
  }

  var FAV_DEFER_KEY = 'am-fav-defer';
  var favDefer = null;
  var favDeferBusy = false;
  var favDeferTimer = null;
  function favDeferMap() {
    if (favDefer) return favDefer;
    favDefer = {};
    try {
      var v = coda.storage.get(FAV_DEFER_KEY, null);
      if (v && typeof v === 'object') favDefer = v;
    } catch (e) { favDefer = {}; }
    return favDefer;
  }
  function favDeferSave() { try { coda.storage.set(FAV_DEFER_KEY, favDeferMap()); } catch (e) { } }
  function favDeferCount() { return Object.keys(favDeferMap()).length; }
  function favDeferAdd(cat, on, isrc, fp) {
    var k = String(cat || '');
    if (!/^\d+$/.test(k)) return;
    var m = favDeferMap();
    m[k] = { on: on ? 1 : 0, at: Date.now(), isrc: isrc || '', fp: fp || '' };
    var keys = Object.keys(m);
    if (keys.length > 100) {
      keys.sort(function (a, b) { return (m[a].at || 0) - (m[b].at || 0); });
      for (var i = 0; i < keys.length - 100; i++) delete m[keys[i]];
    }
    favDeferSave();
    lgWarn('AM 收藏：这次写入没成（限流/网络），已记下意图 ' + (on ? '加 ' : '取消 ') + k + '，恢复后自动补写');
    favDeferSchedule(1500);
  }
  function favDeferSchedule(ms) {
    if (favDeferTimer || favDeferBusy) return;
    if (!favDeferCount()) return;
    var d = Math.max(600, Number(ms) || 0);
    try {
      favDeferTimer = setTimeout(function () { favDeferTimer = null; favDeferFlush(); }, d);
    } catch (e) { favDeferTimer = null; }
  }
  /** 把「限流/断网期间点的星」按顺序补写回去。任何一次仍被判为可重试就停手，等下一轮。 */
  async function favDeferFlush(force) {
    if (favDeferBusy) return 0;
    var m = favDeferMap(), keys = Object.keys(m);
    if (!keys.length) return 0;
    if (!force && throttleUntil && Date.now() < throttleUntil) {
      favDeferSchedule(Math.min(30000, (throttleUntil - Date.now()) + 800));
      return 0;
    }
    if (!hasSession()) return 0;
    favDeferBusy = true;
    var done = 0;
    try {
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], it = m[k];
        if (!it) continue;
        try {
          await favoritesWrite(k, !!it.on);
          delete m[k];
          done++;
          coda.log.info('AM 收藏：补写完成 ' + (it.on ? '加 ' : '取消 ') + k);
        } catch (e) {
          if (likeTransient(e)) { favDeferSchedule(10000); break; }
          delete m[k];
          lgWarn('AM 收藏：补写放弃 ' + k + ' ' + (e && e.message));
        }
      }
      favDeferSave();
    } finally { favDeferBusy = false; }
    // 服务端状态变了：不丢缓存（丢了下次要等网络），只标成过期，让下一次先给旧的再后台换新
    if (done && favCache) favCache.at = 0;
    return done;
  }

  async function favoriteWrite(songId, on, catalogId) {
    if (!hasSession()) throw coda.sources.error('auth-required', '登录 Apple Music 后才能收藏歌曲');
    var cat = catalogId ? String(catalogId) : '';
    if (!/^\d+$/.test(cat)) cat = '';
    // 宿主给的主 id 可能是资料库那套（i.xxx 或老 iTunes 的长负数），
    // 目录 id 单独随 data.catalogId 回来。两个都收成可写形式，写不进去再换另一个。
    var refs = [];
    var main = writableRef(songId);
    if (main) refs.push(main);
    if (cat) {
      var alt = writableRef(cat);
      if (alt && !(main && main.id === alt.id)) refs.push(alt);
    }
    coda.log.info('AM 收藏：入参 id=' + songId + ' cat=' + (cat || '-') + ' → ' +
      (refs.length ? refs.map(function (r) { return r.type + ':' + r.id; }).join(' / ') : '无可用形式'));
    if (!refs.length) throw coda.sources.error('unsupported', '这首歌的 id 认不出来，收藏不了');
    var fav = await favoritePlaylist(true);   // 没有就建，不再直接判「不支持」
    if (!fav) throw coda.sources.error('unsupported', '这个账号里建不了收藏用的歌单，暂时收藏不了');
    var keys = refs.map(function (r) { return r.id; });
    var inside = keys.some(function (k) { return !!fav.ids[k]; });
    if (on && inside) return;
    if (!on && !inside) return;
    if (on) {
      var lastErr = null;
      for (var i = 0; i < refs.length; i++) {
        try {
          await api('/v1/me/library/playlists/' + fav.id + '/tracks', {
            method: 'POST',
            body: { data: [{ id: refs[i].id, type: refs[i].type }] },
          });
          for (var k = 0; k < keys.length; k++) fav.ids[keys[k]] = 1;
          if (refs[i].type === 'library-songs') fav.catToLib[refs[i].id] = refs[i].id;
          coda.log.info('AM 收藏：已加入「喜爱歌曲」' + refs[i].type + ':' + refs[i].id);
          delete ratingCache[songId];
          if (cat) delete ratingCache[cat];
          return;
        } catch (e) {
          lastErr = e;
          lgWarn('AM 收藏：' + refs[i].type + ':' + refs[i].id + ' 写入失败 ' + (e && e.message));
        }
      }
      throw lastErr || coda.sources.error('network', '收藏写入失败');
    }
    // 删曲目要资料库曲目 id（i.xxx / 长负数）；拿目录数字 id 直接 DELETE 一律 404
    var libId = '';
    for (var j = 0; j < refs.length; j++) {
      if (refs[j].type === 'library-songs' && fav.ids[refs[j].id]) { libId = refs[j].id; break; }
    }
    if (!libId) {
      for (var m = 0; m < refs.length; m++) {
        if (fav.catToLib[refs[m].id]) { libId = fav.catToLib[refs[m].id]; break; }
      }
    }
    if (!libId) {
      favCache = null;
      var again = await favoritePlaylist(false);
      for (var q = 0; again && q < refs.length; q++) {
        if (again.catToLib[refs[q].id]) { libId = again.catToLib[refs[q].id]; break; }
        if (again.ids[refs[q].id]) { libId = refs[q].id; break; }
      }
    }
    if (!libId) throw coda.sources.error('not-found', '这首歌不在收藏歌单里');
    await api('/v1/me/library/playlists/' + fav.id + '/tracks/' + libId, { method: 'DELETE' });
    for (var r = 0; r < keys.length; r++) delete fav.ids[keys[r]];
    coda.log.info('AM 收藏：已移出「喜爱歌曲」' + songId + '（' + libId + '）');
    delete ratingCache[songId];
    if (cat) delete ratingCache[cat];
  }

  /** 给曲目补上 isLiked，让列表里的星和 Apple Music 保持一致。
   *  1.4.4：以「喜爱歌曲」歌单为唯一真源（实测写评分 2.8 秒进歌单、取消 3.3 秒移出，
   *  比评分缓存更贴近事实），评分表只在歌单读不到时兜底。
   *  并且喜欢/不喜欢都显式写回去：宿主会复用 Song 对象，只标 true 不标 false，
   *  取消之后那颗星就一直亮着——这是"两边打架"的另一半。 */
  async function markLiked(songs, favIn) {
    if (!songs || !songs.length) return songs;
    var map = {};
    var fav = favIn || null;
    if (!fav) {
      // 1.7.0：评分表和「喜爱歌曲」互不依赖，并行发；以前串着等，一次标星要多花 0.6 秒
      // 3.1.0：这个账号的评分读入口同样是被关掉的（写不让写，读也常回同样的 400），
      // 已经判定为关就只问「喜爱歌曲」，一页标星少一整跳。
      // 5.0.3：调用方没给「喜爱歌曲」时自己取，但只等 450ms——标星状态晚一步不算错，
      // 让整页为它等症状不对。
      if (ratingsClosed()) {
        fav = await raceMs(favoriteIds().catch(function () { return null; }), 450, null);
      } else {
        var both = await raceMs(Promise.all([
          ratingsFor(songs).catch(function () { return {}; }),
          favoriteIds().catch(function () { return null; }),
        ]), 450, null);
        if (both) {
          map = both[0] || {};
          fav = both[1] || null;
        }
      }
    }   // 1.5.7：调用方已经取到「喜爱歌曲」时直接用，省掉一次 1.0 秒的评分表往返
    var pend = pendingMap();
    var liked = 0;
    for (var i = 0; i < songs.length; i++) {
      var id = keyOf(songs[i]);
      var cat = catalogIdOf(songs[i]) || (/^\d+$/.test(id) ? id : '');
      // 1.7.0：除了 id，还认 isrc / 「歌名|艺人」指纹——换区后目录 id 变了，
      // 只有这种身份判断能让别区收藏的那首在本区也亮。
      var sIsrc = String(songs[i].isrc || '') || '';
      var sFp = sIsrc ? '' : localSongFp(songs[i]);
      var inFav = !!(fav && (fav[id] || (cat && fav[cat]) ||
        (sIsrc && fav.isrcs && fav.isrcs[sIsrc]) ||
        (sFp && fav.fps && fav.fps[sFp])));
      // 刚点完、Apple 还没收录的那首算喜欢，别让补偿表和星对不上
      var inPend = !!(pend[id] || (cat && pend[cat]));
      var on = fav ? (inFav || inPend) : (map[id] === 1 || inPend);
      if (!on && localSongLiked(songs[i])) on = true;   // 1.7.0：本地收藏兜底（会员账号本地库恒空，等价于原逻辑）
      if (on) liked++;
      // 宿主读哪个字段名没有公开 schema，常见的几种一起给
      songs[i].isLiked = on;
      songs[i].liked = on;
      songs[i].favorite = on;
      songs[i].isFavorite = on;
    }
    if (liked && !likedLogged) {
      likedLogged = true;
      coda.log.info('AM 喜欢状态：本页 ' + liked + '/' + songs.length + ' 首标为喜欢');
    }
    return songs;
  }

  // 1.3.9：喜欢列表落盘，冷启动先画上次的，后台换新
  // 10 分钟：够快照挡掉冷启动那一次重请求，又不至于让「刚在官方 App 取消收藏」久等不到星灭
  var LIKED_PERSIST_TTL_MS = 10 * 60 * 1000;
  var likedForceFresh = false;
  var likedRefreshBusy = false;
  // 3.1.0：从「活的」收藏集合映射出来的喜欢列表，按 rowsAt 记住，避免每次渲染重算
  var likedMemo = { at: -1, base: null };
  var likedPersistAt = 0;
  function likedPersistKey() { return 'am-liked:' + SESSION_SLOT; }
  function likedSavedTake() {
    try {
      var saved = JSON.parse(coda.storage.get(likedPersistKey(), 'null'));
      if (!saved || !saved.at || !saved.rows || !saved.rows.length) return null;
      if (Date.now() - saved.at > LIKED_PERSIST_TTL_MS) return null;
      // 1.7.0：换区后旧快照里的目录 id 全是别的区服的，交给宿主只会让星全灭
      if (saved.sf && saved.sf !== sfNowSync()) return null;
      return saved.rows;
    } catch (e) { return null; }
  }
  function likedSave(rows) {
    try {
      var slim = [];
      for (var i = 0; i < (rows || []).length && slim.length < 1000; i++) {
        var r = rows[i] || {};
        if (!r.id) continue;
        slim.push({
          id: r.id, title: r.title, artist: r.artist, artistName: r.artistName,
          durationMs: r.durationMs, artwork: r.artwork, isLiked: true, isrc: r.isrc,
          data: r.data ? { catalogId: r.data.catalogId, kind: r.data.kind, duration: r.data.duration } : undefined,
        });
      }
      if (slim.length) coda.storage.set(likedPersistKey(), JSON.stringify({ at: Date.now(), sf: sfNowSync(), rows: slim }));
    } catch (e) { }
  }
  /** 后台把落盘的旧列表换成新的：宿主这次已经拿到旧的了，别让它等 */
  function likedSongsRefreshKick() {
    if (likedRefreshBusy) return;
    likedRefreshBusy = true;
    try {
      setTimeout(function () {
        likedForceFresh = true;
        var run = null;
        try {
          var lib = __caps && __caps['library@1'];
          run = (lib && lib.getLikedSongs) ? lib.getLikedSongs() : null;
        } catch (e1) { run = null; }
        if (!run || !run.then) { likedForceFresh = false; likedRefreshBusy = false; return; }
        run.then(function () { likedForceFresh = false; likedRefreshBusy = false; },
          function () { likedForceFresh = false; likedRefreshBusy = false; });
      }, 1500);
    } catch (e) {
      likedForceFresh = false;
      likedRefreshBusy = false;
    }
  }

  // 歌单曲目数缓存：进一次音乐库不该把所有歌单详情重拉一遍
  var countCache = {};
  var countCacheAt = 0;
  var COUNT_TTL_MS = 30 * 1000;
  var COUNT_WAIT_MS = 900;      // 3.0.0：大库（> COUNT_WAIT_SMALL 个待数）最多等这么久，剩下的后台补
  var COUNT_WAIT_SMALL = 12;
  var countDirty = false;   // 收藏改过，曲目数缓存必须作废一次
  // 1.9.2：歌单曲目数落盘（10 分钟内有效）。曲目数要一条一条问 limit=1，
  // 4 个歌单并发也要 0.6 秒；落盘后重启进音乐库直接有数，不用再等这一轮。
  var COUNT_PERSIST_TTL_MS = 10 * 60 * 1000;
  function countPersistKey() { return 'am-plcount:' + SESSION_SLOT; }
  function countLoadSaved() {
    if (countCacheAt) return;
    try {
      var saved = JSON.parse(coda.storage.get(countPersistKey(), 'null'));
      if (saved && saved.c && saved.at && Date.now() - saved.at < COUNT_PERSIST_TTL_MS) {
        countCache = saved.c;
        countCacheAt = saved.at;
      }
    } catch (e) { /* 存坏了就当没有 */ }
  }
  function countSave() {
    try { coda.storage.set(countPersistKey(), JSON.stringify({ at: countCacheAt || Date.now(), c: countCache })); } catch (e) { }
  }
  function countBust() {
    countCache = {};
    countCacheAt = 0;
    try { coda.storage.remove(countPersistKey()); } catch (e) { }
  }
  var countRefreshBusy = null;
  /* 3.0.0：某个歌单的曲目数正在别处数着，这次就别重复发，也别再为它等——宿主换页
   *  回来会立刻再要一次列表，那时上一轮还在飞，重复发只会把同一批 limit=1 再打一遍。 */
  var countInflight = {};
  var countsPassBusy = null;      // 3.0.0：正在跑的一轮「数曲目」，后来的列表直接搭这趟车
  /** 1.5.2：曲目数过期不阻塞界面——先在后台把这几条核对一遍，改完落盘，下次进来就是新的 */
  function countRefreshBackground(items, idxs) {
    if (countRefreshBusy) return countRefreshBusy;
    var ids = [];
    for (var i = 0; i < idxs.length; i++) {
      var it = items[idxs[i]];
      if (it && it.id) ids.push(String(it.id));
    }
    if (!ids.length) return null;
    countRefreshBusy = (async function () {
      for (var k = 0; k < ids.length; k += PARALLEL) {
        await Promise.all(ids.slice(k, k + PARALLEL).map(async function (pid) {
          try {
            var cnt = await api('/v1/me/library/playlists/' + pid + '/tracks', { quiet: true, query: { limit: '1' } });
            var total = cnt && cnt.meta && cnt.meta.total;
            if (typeof total === 'number') countCache[pid] = total;
          } catch (e) { }
        }));
      }
      countCacheAt = Date.now();
      try { countSave(); } catch (e) { }
    })().catch(function () { }).then(function () { countRefreshBusy = null; });
    return countRefreshBusy;
  }

  // 曲目详情缓存：宿主更新播放队列时会反复问同一批 id
  var songCache = {};
  var songCacheAt = 0;
  var SONG_TTL_MS = 5 * 60 * 1000;

  /** 歌单详情的曲目关系只带第一页，超过一页的按 /tracks 端点补齐 */
  async function playlistTracks(item, basePath) {
    var rel = item.relationships && item.relationships.tracks;
    var rows = (rel && rel.data) || [];
    var total = (rel && rel.meta && rel.meta.total) || rows.length;
    if (rows.length < total && rows.length < 1000) {
      // 1.9.2：翻页改成并发。长歌单（助眠 242 首、热门 300 首）以前是一页一页串着等，
      // 每页约 0.6 秒；现在首屏之后剩下的页一次性发出去，最慢那页说了算。
      rows = await tracksPagesParallel(basePath, rows, total, 1000);
    }
    return rows;
  }

  /** 曲目翻页并发：已知总数时把剩余页一次性发出去（最多 4 条同时在途），失败就用手上这批 */
  async function tracksPagesParallel(basePath, rows, total, cap) {
    var out = rows.slice();
    var limit = 100;
    var offsets = [];
    for (var off = out.length; off < total && off < cap; off += limit) offsets.push(off);
    if (!offsets.length) return out;
    var PAR = 6;
    for (var i = 0; i < offsets.length; i += PAR) {
      var slice = offsets.slice(i, i + PAR);
      var got = await Promise.all(slice.map(async function (o) {
        try {
          return dataList(await api(basePath + '/tracks', { quiet: true, query: { limit: String(limit), offset: String(o) } })) || [];
        } catch (e) { return null; }
      }));
      for (var g = 0; g < got.length; g++) {
        if (!got[g] || !got[g].length) return out;      // 有页拿不到就停在完整的那一段，别留下空洞
        out = out.concat(got[g]);
      }
      if (out.length >= total) break;
    }
    return out.slice(0, Math.min(total, cap));
  }

  /** 资料库列表自动翻页：Apple 单页最多 100 条，不翻页会把大库截断成第一屏 */
  async function libraryAll(path, mapper, max, extra) {
    max = max || 300;
    var out = [];
    var offset = 0;
    var first = true;
    while (out.length < max) {
      var q = { limit: '100' };
      if (extra) Object.keys(extra).forEach(function (k) { q[k] = extra[k]; });
      if (offset) q.offset = String(offset);
      var json;
      try {
        json = await api(path, { query: q });
      } catch (e) {
        if (e && e.code === 'unsupported') return first ? [] : out;
        if (first) throw e;
        break;                 // 翻页途中失败就用手上这批，不整页报错
      }
      first = false;
      var rows = dataList(json);
      if (!rows.length) break;
      for (var i = 0; i < rows.length; i++) out.push(mapper(rows[i]));
      if (rows.length < 100) break;
      offset += rows.length;
    }
    return out.slice(0, max);
  }

  /* 2.4.28 全局节流：Apple 对 amp-api 按账号限流。真机日志里一次开机能在一两秒内
   *  发出几十个请求（探索页 18 行 + 推荐兜底 + 详情 + 资料库卡名），直接吃 429；
   *  冷却一结束宿主又整页重取，于是「限流 → 冷却 → 再限流」死循环，用户看到的就是
   *  探索页那句「加载失败 · Apple 限流冷却中」。这里给所有请求排队：
   *  最多 3 个并发、相邻两次至少隔 90ms（冷却期内收紧成 1 并发 400ms）。 */
  var PACE_MAX = 3, PACE_GAP = 90, PACE_GAP_COLD = 400, PACE_BACK_PROMOTE = 1500;
  var paceActive = 0, paceQueue = [], paceLastAt = 0, paceTimer = null;
  /* 3.0.0 双车道：3.0.0 之前前后台共用一条 FIFO 队列，探索页那 20 个关键词货架请求
   *  一占，用户紧接着敲的搜索、刚点开的歌单全排在它们后面「一条一条等发」。真机表现就是
   *  「刚启动搜什么都要两三秒」。现在拆成两条：前台（用户正等着的）优先发，后台（预热、
   *  货架补行、索引重建）只在前台空档里挤进去；总在途数还是 3，Apple 侧看到的速率不变。 */
  var paceBackActive = 0, paceBackQueue = [];
  function paceCold() { return !!(throttleUntil && Date.now() < throttleUntil); }
  function paceWarmup() { return Date.now() - bootAt < 10000; }
  function paceGapMs() { return paceCold() ? PACE_GAP_COLD : (paceWarmup() ? 300 : PACE_GAP); }
  function pacePump() {
    if (!paceQueue.length && !paceBackQueue.length) return;
    var now = Date.now();
    var wait = Math.max(0, paceLastAt + paceGapMs() - now);
    if (wait > 0) {
      if (!paceTimer) paceTimer = setTimeout(function () { paceTimer = null; pacePump(); }, wait);
      return;
    }
    var cold = paceCold();
    var job = null, back = false;
    if (paceQueue.length) job = paceQueue.shift();
    else if (!cold && paceBackQueue.length) {
      // 后台等太久（前台一直有活、用户反复搜索）就提级，别让探索页永远出不来
      var head = paceBackQueue[0];
      if (now - (head.at || 0) >= PACE_BACK_PROMOTE) job = paceBackQueue.shift();
      else if (paceActive < 2 && paceActive + paceBackActive < PACE_MAX) {
        // 后台只在「前台一条都没排队、也还有空档」时才发；冷却期（吃过 429）完全停发
        job = paceBackQueue.shift();
        back = true;
      }
    }
    if (!job) {
      if (paceBackQueue.length && !paceTimer) {
        paceTimer = setTimeout(function () { paceTimer = null; pacePump(); }, 120);
      }
      return;
    }
    if (back) paceBackActive++; else paceActive++;
    paceLastAt = now;
    var done = function (ok, v) {
      if (back) paceBackActive--; else paceActive--;
      if (ok) job.ok(v); else job.no(v);
      pacePump();
    };
    job.run().then(function (v) { done(true, v); }, function (e) { done(false, e); });
    if (paceQueue.length || paceBackQueue.length) pacePump();
  }
  /* back: true = 后台（预热/货架），'hint' = 后台但插队（联想词：用户能看见，比预热重要） */
  function paced(fn, back) {
    return new Promise(function (ok, no) {
      var job = { run: fn, ok: ok, no: no, at: Date.now() };
      if (!back) paceQueue.push(job);
      else if (back === 'hint') paceBackQueue.unshift(job);
      else paceBackQueue.push(job);
      pacePump();
    });
  }

  async function apiRaw(path, opts) {
    opts = opts || {};
    var cred = opts.cred || currentCred();
    var headers = {};

    // amp-api requires the web origin; replay the captured cookies because the
    // sign-in web view uses a non-persistent store that is wiped on close.
    headers['Origin'] = 'https://music.apple.com';
    if (cred && cred.cookie) headers['Cookie'] = cred.cookie;
    var bearer = (cred && cred.dev) || devToken;
    if (bearer) headers['Authorization'] = 'Bearer ' + bearer;
    if (cred && cred.token) headers['Music-User-Token'] = cred.token;

    var init = {
      method: opts.method || 'GET',
      headers: headers,
      timeout: opts.timeout || 20000,
      query: opts.query || {},
    };
    if (opts.body) init.json = opts.body;

    return paced(function () { return coda.net.fetch(BASE + path, init); }, opts.back === 'hint' ? 'hint' : !!opts.back);
  }

  // 账号没有「云资料库」权限（未订阅 Apple Music、或所在地区不开放同步资料库）时，
  // /v1/me/library/* 一律返回 400 + code 40015 + "privilege: CloudLibrary"。
  // 这不是登录失效也不是网络问题，只提示一次，之后静默，否则一次进资料库页会刷满日志。
  var cloudLibraryDenied = false;
  // 1.9.2：Apple 说「没有资料库权限」之后，两分钟内不再去撞 /v1/me/library：
  // 非会员账号每次刷新音乐库都要连撞好几次、每次 0.4 秒重试 + 0.9 秒失败，纯属白等。
  var cloudLibraryDeniedAt = 0;
  // 2.4.23：这个结论以前只存在内存里（45 秒）。插件每次启动都会新建实例，
  // 非会员账号于是每次开机进音乐库都要先撞一次 /v1/me/library，
  // 撞完还要等 0.4s + 0.9s 两轮重试——真机日志「歌单列表 0 个，用时 430~874ms」就是它。
  // 现在按「账号」把这个结论落盘记住（2 小时内不再撞），
  // 换号登录、店面切换、或哪天读资料库真的成功了都会清掉这条。
  var LIB_DENY_KEY = 'am-libdeny';
  var LIB_DENY_MS = 2 * 3600 * 1000;
  var libDenyMemo = null;
  function libDenyFile() {
    if (libDenyMemo) return libDenyMemo;
    try {
      var raw = coda.storage.get(LIB_DENY_KEY, '');
      libDenyMemo = raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { libDenyMemo = {}; }
    return libDenyMemo;
  }
  function libDenyBlocked(opts) {
    var m = libDenyFile();
    if (!m || !m.k || !m.at) return false;
    if (m.k !== (membershipKey(opts && opts.cred) || 'anon')) return false;
    return Date.now() - m.at < LIB_DENY_MS;
  }
  function libDenyMark(opts) {
    var m = { k: membershipKey(opts && opts.cred) || 'anon', at: Date.now() };
    libDenyMemo = m;
    try { coda.storage.set(LIB_DENY_KEY, JSON.stringify(m)); } catch (e) { }
  }
  function libDenyClear() {
    if (!libDenyMemo) libDenyFile();
    if (!libDenyMemo || !libDenyMemo.k) return;
    libDenyMemo = {};
    try { coda.storage.set(LIB_DENY_KEY, ''); } catch (e) { }
  }
  // 最近一次成功读资料库的时间与账号：会员判定可以直接用它，不必再发请求
  var libraryOkAt = 0;
  var libraryOkKey = '';

  /** 「没有权限/不支持」这类错误重试也不会好，打个标记让 apiRetry 直接放弃。
   *  宿主对 coda.sources.error 的 code 实现不一定一致，所以除了 code 还挂一个自有属性。 */
  function noPrivError(msg) {
    var e = coda.sources.error('unsupported', msg);
    try { e.noRetry = true; } catch (e2) { }
    return e;
  }

  var favWarnAt = 0;    // 收藏读失败一分钟只 warn 一条
  var authToldAt = 0;   // 同一条 auth 失败一分钟内只记一次日志，别刷屏
  var probingSession = false;

  /** 静默探活：店面接口 200 说明会话还在。探活本身失败当作「还活着」，不误踢登录 */
  var aliveAt = 0;
  var aliveVal = true;

  async function sessionAlive() {
    if (probingSession) return true;
    if (Date.now() - aliveAt < 60 * 1000) return aliveVal;   // 一分钟内复用上次结论
    probingSession = true;
    try {
      var r = await apiRaw('/v1/me/storefront');
      aliveAt = Date.now();
      aliveVal = r.status === 200;
      return aliveVal;
    } catch (e) {
      aliveAt = Date.now();
      aliveVal = true;
      return true;
    } finally {
      probingSession = false;
    }
  }

  // 同一个接口反复失败只报一次（连点喜欢、连续 404 之类），后面的降到 info
  var failSeen = {};
  var failSeenCount = 0;
  var likeDiagDone = false;

  // ---- 请求层：并发合并 + 幂等重试（1.4.7） -------------------------------
  // 宿主会同时刷新资料库、喜欢列表和播放页，三处各自去拉同一个「喜爱歌曲」歌单，
  // 白跑两三趟还更容易踩限流。同一份 GET 在飞行中只发一次，后来者等结果。
  var inflightGet = {};

  function inflightKey(path, opts) {
    if (!opts || (opts.method && opts.method !== 'GET')) return '';
    var cred = opts.cred || currentCred();
    var who = cred ? (cred.token ? String(cred.token).slice(-8) : 'cred') : 'anon';
    return 'GET ' + who + ' ' + path + ' ' + JSON.stringify(opts.query || {});
  }

  function cloneJson(v) {
    if (v == null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  // 网络抖动、超时、5xx 只对幂等 GET 再试一次；写操作绝不重试——
  // 重试一次「喜欢」就是两次写入，比失败更糟。4xx 是明确的客户端错误，重试没意义。
  async function apiRetry(path, opts) {
    try {
      return await apiOnce(path, opts);
    } catch (e) {
      var st = e && e.status;
      var idem = !opts || !opts.method || opts.method === 'GET';
      var clientErr = st >= 400 && st < 500;
      // 2.4.23：'unsupported'（没有资料库权限、接口不支持这类）永远不会因为重试变好，
      // 以前它 status 为空 → 被判成可重试 → 白睡 400ms 再撞一次。
      // 非会员账号每次进音乐库那 400~900ms 里有一半是这么来的。
      if (!idem || clientErr ||
        (e && (e.noRetry || e.code === 'auth-required' || e.code === 'unsupported'))) throw e;
      await sleepMs(400);
      return await apiOnce(path, opts);
    }
  }

  async function api(path, opts) {
    var key = inflightKey(path, opts);
    if (key && inflightGet[key]) {
      // 后来者拿副本：和首个调用方共用同一个可变对象，谁改了另一边就跟着变
      return cloneJson(await inflightGet[key]);
    }
    var task = apiRetry(path, opts);
    if (key) {
      inflightGet[key] = task;
      var drop = function () { if (inflightGet[key] === task) delete inflightGet[key]; };
      task.then(drop, drop);
    }
    return await task;
  }
  // -------------------------------------------------------------------------

  var throttleUntil = 0;
  // 5.6.2：冷却开始时刻 + 上一次「预约穿越冷却」的时刻，给前台搜索留一条缝
  var throttleAt = 0;
  var coldProbeAt = 0;
  // 5.6.3：插件实例起来多久了。开机头 10 秒 Apple 配额最容易被一串首屏请求打满，
  //   这段时间把发请求的间隔从 90ms 放宽到 300ms，宁可慢一点也别吃 429。
  var bootAt = Date.now();
  var throttleTold = false;
  var throttleTimer = null;
  var throttleHits = 0;         // 2.4.28：这一段时间里连续吃了几次 429
  var throttleLastAt = 0;       // 上一次 429 的时间，用来做衰减

  async function apiOnce(path, opts) {
    if (throttleUntil && Date.now() < throttleUntil) {
      // 5.6.2：用户正等着的搜索可以穿一次冷却。冷却按账号算没错，可 Apple 的 429
      //   往往几秒就散；一刀切全挡回去，搜索页只能退回几首旧结果（真机反馈「搜出来的
      //   歌太少」就是这么来的）。只给搜索开缝，6 秒最多一次，失败照旧延长冷却。
      var canProbe = !!(opts && opts.coldProbe) &&
        Date.now() - (throttleAt || 0) > 3000 &&
        Date.now() - coldProbeAt > 6000;
      if (!canProbe) {
        throw coda.sources.error('network', 'Apple 限流冷却中，稍后重试');
      }
      coldProbeAt = Date.now();
    }
    if (path.indexOf('/v1/me/library') === 0) {
      if (cloudLibraryDenied && Date.now() - cloudLibraryDeniedAt < 45 * 1000) {
        throw noPrivError('当前账号没有资料库权限（未订阅或地区不支持）');
      }
      if (libDenyBlocked(opts)) {
        throw noPrivError('当前账号没有资料库权限（未订阅或地区不支持）');
      }
    }
    var res = await apiRaw(path, opts);
    if (res.ok && path.indexOf('/v1/me/library') === 0) {
      // 资料库读成功就是「有订阅」最硬的证据，记下来给设置页用，省一次探测
      libraryOkAt = Date.now();
      libraryOkKey = membershipKey(opts && opts.cred);
      libDenyClear();
    }
    if (res.status === 401 || res.status === 403) {
      // 401 是登录过期；403 未必——区域限制、个别内容不可用也会 403。
      // 真机日志实测（iPhone 03:21:37 资料库 200、03:21:41 收藏同一凭证 401）：
      // 开机瞬间 media-user-token 还在刷新时，同一份凭证会瞬时被拒。先隔 350ms
      // 静默重试一次，能过就当没发生，别把一次抖动报成「登录已过期」。
      if (hasSession()) {
        try {
          await sleep(350);
          var retryAuth = await apiRaw(path, opts);
          if (retryAuth && retryAuth.ok) {
            if (path.indexOf('/v1/me/library') === 0) {
              libraryOkAt = Date.now();
              libraryOkKey = membershipKey(opts && opts.cred);
            }
            return retryAuth;
          }
          if (retryAuth) res = retryAuth;
        } catch (e) { /* 重试本身失败就按原结论走 */ }
      }
      // 再静默探一次店面接口，会话还活着就按网络错误报，别把人莫名其妙踢下线。
      if ((res.status === 403 || res.status === 401) && await sessionAlive()) {
        if (res.status === 403) throw coda.sources.error('network', 'HTTP 403');
        // 401 但店面接口还通：多半是资料库这条链路的凭证没就绪，报网络错误让宿主重试，
        // 不乱提示重新登录。
        throw coda.sources.error('network', 'HTTP 401');
      }
      if (hasSession() && Date.now() - authToldAt > 60 * 1000) {
        authToldAt = Date.now();
        lgWarn('AM auth', res.status, path);   // 没凭证时的 401 不是过期
      }
      throw coda.sources.error('auth-required', 'Apple Music 登录已过期，请重新登录');
    }
    if (!res.ok) {
      // Surface Apple's error body in the exported run log (warn only). Cookies and
      // tokens are never logged; this is the gateway's own JSON message.
      var body = '';
      try { body = (await res.text() || '').slice(0, 240); } catch (e) {}
      if (res.status === 400 && /40015|CloudLibrary/i.test(body)) {
        // 开机瞬间/换区之后，店面与会话没就绪时 Apple 会短暂回 40015，过一会儿又是 200。
        // 2.2.5：真机在蜂窝弱网下连一次 400ms 的重试都赶不上，一次失败就把资料库和收藏
        // 判成「没订阅」并静默 2 分钟——表现就是换区回来星全是空心、资料库 0 个歌单。
        // 改成 3 次退避（0.5s / 1.2s / 2.6s），任一次 200 就当没发生。
        var waits = [500, 1200, 2600];
        for (var w = 0; w < waits.length; w++) {
          try {
            await sleep(waits[w]);
            var retry = await apiRaw(path, opts);
            if (retry && retry.ok) {
              if (path.indexOf('/v1/me/library') === 0) {
                libraryOkAt = Date.now();
                libraryOkKey = membershipKey(opts && opts.cred);
              }
              return retry;
            }
          } catch (e) { /* 这一次不行再等下一轮 */ }
        }
        cloudLibraryDeniedAt = Date.now();
        libDenyMark(opts);
        if (!cloudLibraryDenied) {
          cloudLibraryDenied = true;
          lgWarn('AM 资料库：当前账号没有 CloudLibrary 权限（未订阅 Apple Music 或地区不支持），资料库相关入口本次为空；换成有订阅的账号重新登录才会恢复');
          // 弹窗按「账号 + 当天」去重：宿主每次启动都会重建插件实例，内存标记挡不住，
          // 一个没订阅的号天天开机被弹一次太吵；日志还是每次留一条，方便排查
          try {
            var tk = 'am-libtoast:' + (membershipKey(opts && opts.cred) || 'anon');
            var now = new Date();
            var today = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
            if (coda.storage.get(tk, '') !== today) {
              coda.storage.set(tk, today);
              coda.ui.toast('当前账号没有资料库权限（未订阅或地区不支持），资料库会是空的');
            }
          } catch (e) { /* 存不了就干脆不弹，别每次开机都吵 */ }
        }
        throw coda.sources.error('unsupported', '当前账号没有资料库权限（未订阅或地区不支持）');
      }
      // 资料库部分接口不收 limit：Apple 回 40004 "Limit may not be supplied on this request"。
      // 去掉 limit/offset 重发一次，别让一个分页参数把整页数据打空。
      if (res.status === 400 && opts && opts.query && (opts.query.limit != null || opts.query.offset != null) &&
          /40004|Limit may not be supplied/i.test(body || '')) {
        var q2 = {};
        Object.keys(opts.query).forEach(function (k) {
          if (k !== 'limit' && k !== 'offset') q2[k] = opts.query[k];
        });
        var o2 = {};
        Object.keys(opts).forEach(function (k) { o2[k] = opts[k]; });
        o2.query = q2;
        return await api(path, o2);
      }
      // 429 是 Apple 的限流，不是内容问题：重试只会更糟，只说一次，并把冷却期内的
      // 请求降成静默，避免一次限流刷出一屏失败。冷却原来 90 秒，搜索页一被限流
      // 就是一分半的空白骨架屏，缩到 30 秒；配合搜索的组合请求，正常很少会再撞上。
      if (res.status === 429) {
        // 2.4.28：冷却时间按次数退避（30s → 50s → 70s → 90s → 110s，上限 110s）。
        // 以前固定 30 秒、而且一冷却完立刻让宿主整页重取，重取又是几十个请求，
        // 二十秒内必然再吃一次 429 —— 真机日志 01:16 → 01:17 → 01:31 → 01:32 就是这圈。
        var lastAt = throttleLastAt || 0;
        throttleLastAt = Date.now();
        // 距上次 429 超过 10 分钟算新的一轮，计数从 0 开始
        if (!lastAt || Date.now() - lastAt > 10 * 60 * 1000) throttleHits = 0;
        // 5.6.3：搜索的「试探」不算新一轮限流，否则用户每搜一次就把冷却越拖越长
        if (!(opts && opts.coldProbe)) throttleHits = Math.min(5, throttleHits + 1);
        var waitSec = 30 + (throttleHits - 1) * 20;
        throttleAt = Date.now();
        throttleUntil = throttleAt + waitSec * 1000;
        if (!throttleTold) {
          throttleTold = true;
          lgWarn('AM 限流 429（' + path + '）：Apple 返回请求过多，' + waitSec + ' 秒内只读缓存，不再打网络' +
            (throttleHits > 1 ? '（这段时间第 ' + throttleHits + ' 次，已自动加长冷却）' : ''));
          try { coda.ui.toast('Apple 限流了，稍等一会儿再操作'); } catch (e) { /* 没有 toast 就算了 */ }
        }
        // 冷却结束后自动让宿主重问一遍；但等 2.5 秒再叫，别和用户手上的操作撞成一堆。
        // 连着三次以上就不再自动重取（那只会再撞一次 429），日志写清楚让用户自己下拉。
        if (!throttleTimer) {
          throttleTimer = setTimeout(function () {
            throttleTimer = null;
            throttleUntil = 0;
            throttleTold = false;
            // 3.1.0：冷却是按「账号」的，冷却期间点下的星都记在补写队列里，先补写再谈刷新
            try { favDeferSchedule(1200); } catch (eDf) { }
            if (throttleHits >= 3) {
              try { lgWarn('AM 限流已连续 ' + throttleHits + ' 次，这次不再自动重取；稍后手动下拉刷新即可'); } catch (eL2) { }
              return;
            }
            setTimeout(function () {
              try { lgWarn('AM 限流冷却结束，请宿主重新取一遍内容'); } catch (eLog) { }
              try { if (pluginHandle && pluginHandle.changed) pluginHandle.changed(); } catch (eCh) { }
            }, 2500);
          }, waitSec * 1000 + 1000);
        }
        throw coda.sources.error('network', 'Apple 限流（429），稍后重试');
      }
      // 404 是"这条内容不存在"（无歌词、已下架、跨区不可用），属于正常业务结果，不进 warn
      if (res.status === 404) coda.log.info('AM 404', path);
      else if (opts.quiet) coda.log.info('AM quiet failed', res.status, path);
      else {
        var sig = res.status + ' ' + path.replace(/\/[^/]*$/, '/:id');
        if (!failSeen[sig]) {
          if (failSeenCount > 200) { failSeen = {}; failSeenCount = 0; }   // 长会话别让去重表无限涨
          failSeen[sig] = 1;
          failSeenCount++;
          lgWarn('AM request failed', res.status, path, body);
        } else {
          coda.log.info('AM request failed again', res.status, path);
        }
      }
      var werr = coda.sources.error('network', 'HTTP ' + res.status);
      werr.body = body;
      werr.status = res.status;      // 请求层靠它区分「值得重试的 5xx」和「别重试的 4xx」
      throw werr;
    }
    // 204 / 空 body 在写操作（PUT、POST、DELETE）里很常见，res.json() 会直接抛，
    // 把成功的操作报成失败，所以先取文本再自己解析。
    // 写操作成功后丢弃飞行中的 GET：那些响应是写之前发出的，读回来就是旧状态
    if (opts && opts.method && opts.method !== 'GET') inflightGet = {};
    var text2 = '';
    try { text2 = await res.text(); } catch (e) { text2 = ''; }
    if (!text2) return {};
    try { return JSON.parse(text2); } catch (e) { return {}; }
  }

  // Catalog content is tied to a storefront; when the account session is gone
  // the account storefront API 403s and we fall back to the SSR-observed one.
  // A catalog id from another storefront 404s there, so retry cn/us in order.
  var lastCatalogStorefront = '';

  // /v1/catalog/{sf}/artists/{id}/songs 的 limit 上限是 20：24 以上直接
  // 400「Value must be an integer less than or equal to 20」。宿主默认要 50，
  // 以前一页就 400、整个「全部歌曲」列表是空的。这里按 20 一页翻，最多 3 页。
  // 4.9.5：艺人页的歌曲列表按 (艺人, 页) 记 90 秒。真机上「艺人页 → 全部歌曲」
  // 会把同一页再要一遍（第二遍 1.2 秒里有 1.15 秒就是白等同一笔 cn 404），
  // 顺着列表往下滑、退回来再进也都在这个窗口里。
  var artistPageCache = {};
  var ARTIST_PAGE_TTL_MS = 90 * 1000;
  function artistPageKey(id, page, off) { return id + '|' + page + '|' + off; }
  async function artistSongs(id, limit, offset) {
    var want = numOr(limit, 20);
    var start = numOr(offset, 0);
    var rows = [];
    while (rows.length < want) {
      var page = Math.min(want - rows.length, 20);
      if (page <= 0) break;
      var pOff = start + rows.length;
      var ck = artistPageKey(id, page, pOff);
      var hit = artistPageCache[ck];
      var batch = null;
      if (hit && Date.now() - hit.at < ARTIST_PAGE_TTL_MS) batch = hit.rows;
      if (!batch) {
        var json = await catalogFetch('artists/' + id + '/songs', '', {
          limit: String(page),
          offset: String(pOff),
          // 这一发保持只带 artists：艺人页的曲目列表是「视图」端点，多塞关系一旦被
          // 网关判 400 整页就空了。专辑 id 交给后面的 hydrate（走 /songs?ids= 批量，
          // 已验证支持 include=artists,albums）和专辑名倒排表补，也能补上。
          include: 'artists',
        });
        batch = dataList(json);
        if (Object.keys(artistPageCache).length > 120) artistPageCache = {};
        artistPageCache[ck] = { at: Date.now(), rows: batch };
      }
      rows = rows.concat(batch);
      if (batch.length < page) break;   // 到头了
      if (rows.length >= 60) break;     // 一次最多翻三页，别把一个列表拖成六秒
    }
    return rows.slice(0, want);
  }

  // 每条目录歌单在哪个区服取到过：换区之后仍先按它自己的区服去取详情，
  // 否则「港区内容区查国区/日区歌单」一律 404，卡片变 0 首，严重的还会被
  // 当成「Apple 侧已删除」清出资料库（用户看到的就是切外区后歌单变少）。
  var catSfMap = null;
  var CAT_SF_KEY = 'am-plsf:' + SESSION_SLOT;
  function catSfLoad() {
    if (catSfMap) return;
    try { catSfMap = JSON.parse(coda.storage.get(CAT_SF_KEY, '{}')) || {}; }
    catch (e) { catSfMap = {}; }
    if (typeof catSfMap !== 'object' || !catSfMap) catSfMap = {};
  }
  function catSfGet(cat) {
    catSfLoad();
    var v = catSfMap[String(cat || '')];
    return v && /^[a-z]{2}$/.test(v) ? v : '';
  }
  var catSfSavedAt = 0;
  function catSfSet(cat, sf) {
    cat = String(cat || '');
    if (!cat || !/^[a-z]{2}$/.test(String(sf || ''))) return;
    catSfLoad();
    if (catSfMap[cat] === sf) return;
    catSfMap[cat] = sf;
    if (Date.now() - catSfSavedAt < 1500) return;   // 批量补曲目时别一条一落盘
    catSfSavedAt = Date.now();
    try { coda.storage.set(CAT_SF_KEY, JSON.stringify(catSfMap)); } catch (e) { }
    if (Object.keys(catSfMap).length > 600) { catSfMap = {}; }   // 太大就重学，内存可控
  }

  // 4.9.5：「这条 id 在这个区服 404」的负缓存。真机量到的一次 404 要 1.0~1.1 秒
  // （锁国区时进周杰伦页：cn 404 1.1s、hk 200 50ms），而且每跳都会重来一遍。
  // 记住 30 分钟，期间把这个区服排到候选队伍最后；到期自动作废，上架了新内容照旧能取到。
  var sfMissMap = null;
  var SF_MISS_KEY = 'am-sfmiss:' + SESSION_SLOT;
  var SF_MISS_MS = 30 * 60 * 1000;
  var sfMissSavedAt = 0;
  function sfMissLoad() {
    if (sfMissMap) return;
    try { sfMissMap = JSON.parse(coda.storage.get(SF_MISS_KEY, '{}')) || {}; }
    catch (e) { sfMissMap = {}; }
    if (typeof sfMissMap !== 'object' || !sfMissMap) sfMissMap = {};
  }
  function sfMissGet(key) {
    sfMissLoad();
    var rec = sfMissMap[String(key || '')];
    if (!rec || !rec.s || !rec.at) return null;
    if (Date.now() - rec.at > SF_MISS_MS) return null;
    return String(rec.s).split(',');
  }
  function sfMissMark(key, sf) {
    key = String(key || '');
    if (!key || !/^[a-z]{2}$/.test(String(sf || ''))) return;
    sfMissLoad();
    var rec = sfMissMap[key] || { s: '', at: 0 };
    var have = rec.s ? rec.s.split(',') : [];
    if (have.indexOf(sf) >= 0) { rec.at = Date.now(); return; }
    have.push(sf);
    rec.s = have.slice(-3).join(',');       // 一条最多记三个区服，别让它无界增长
    rec.at = Date.now();
    sfMissMap[key] = rec;
    if (Date.now() - sfMissSavedAt < 1500) return;
    sfMissSavedAt = Date.now();
    var keys = Object.keys(sfMissMap);
    if (keys.length > 400) {
      // 太胖就整表重学：留着只会让落盘越来越慢，30 分钟后又都是新鲜结论
      for (var i = 0; i < keys.length && Object.keys(sfMissMap).length > 300; i++) {
        if (Date.now() - (sfMissMap[keys[i]].at || 0) > 5 * 60 * 1000) delete sfMissMap[keys[i]];
      }
    }
    try { coda.storage.set(SF_MISS_KEY, JSON.stringify(sfMissMap)); } catch (e) { }
  }

  // 1.6.1：艺人页跳不动，多半是这个艺人在「内容区 / cn / us」都没有页面。
  // 记一份「艺人 → 哪个区服取到过」，下次直接去那个区，不再一个个试。
  var artSfMap = null;
  var ART_SF_KEY = 'am-artsf:' + SESSION_SLOT;
  function artSfLoad() {
    if (artSfMap) return;
    try { artSfMap = JSON.parse(coda.storage.get(ART_SF_KEY, '{}')) || {}; }
    catch (e) { artSfMap = {}; }
    if (typeof artSfMap !== 'object' || !artSfMap) artSfMap = {};
  }
  function artSfGet(id) {
    artSfLoad();
    var v = artSfMap[String(id || '')];
    return v && /^[a-z]{2}$/.test(v) ? v : '';
  }
  var artSfSavedAt = 0;
  function artSfSet(id, sf) {
    id = String(id || '');
    sf = String(sf || '');
    if (!id || !/^[a-z]{2}$/.test(sf)) return;
    artSfLoad();
    if (artSfMap[id] === sf) return;
    artSfMap[id] = sf;
    if (Date.now() - artSfSavedAt < 1500) return;
    artSfSavedAt = Date.now();
    try { coda.storage.set(ART_SF_KEY, JSON.stringify(artSfMap)); } catch (e) { }
    if (Object.keys(artSfMap).length > 600) { artSfMap = {}; }
  }
  // 艺人页兜底的区服顺序：美区曲库最全，其次常见区
  var ART_SF_FALLBACK = ['us', 'gb', 'jp', 'kr', 'tw', 'hk', 'cn'];

  // 5.5.0：专辑也有同样的毛病——日区/港区独占的专辑，用本区 id 去 cn/us 只会 404，
  // 宿主就报「这张专辑在当前地区不可用」或者干脆不跳。记一份「专辑 id → 在哪个区服
  // 取到过」，下次直接冲那个区，和歌单/艺人一个待遇。
  var albSfMap = null;
  var ALB_SF_KEY = 'am-albsf:' + SESSION_SLOT;
  function albSfLoad() {
    if (albSfMap) return;
    try { albSfMap = JSON.parse(coda.storage.get(ALB_SF_KEY, '{}')) || {}; }
    catch (e) { albSfMap = {}; }
    if (typeof albSfMap !== 'object' || !albSfMap) albSfMap = {};
  }
  function albSfGet(id) {
    albSfLoad();
    var v = albSfMap[String(id || '')];
    return v && /^[a-z]{2}$/.test(v) ? v : '';
  }
  var albSfSavedAt = 0;
  function albSfSet(id, sf) {
    id = String(id || '');
    sf = String(sf || '');
    if (!id || !/^[a-z]{2}$/.test(sf)) return;
    albSfLoad();
    if (albSfMap[id] === sf) return;
    albSfMap[id] = sf;
    if (Date.now() - albSfSavedAt < 1500) return;   // 批量补 id 时别一条一落盘
    albSfSavedAt = Date.now();
    try { coda.storage.set(ALB_SF_KEY, JSON.stringify(albSfMap)); } catch (e) { }
    if (Object.keys(albSfMap).length > 800) { albSfMap = {}; }
  }

  // 5.5.0：「专辑名 + 艺人名 → 专辑 id」的倒排表。歌单/榜单/资料库这些列表接口
  // 只给 attributes.albumName，不给 albums 关系；可只要以前在哪次专辑页/搜索里
  // 见过这张专辑，这里就有 id，可以同步补上、零请求。真机宿主库里 70% 的 AM 曲目
  // 卡在「有艺人 id、没专辑 id」上，光靠发请求补永远追不上专辑页的浏览速度。
  var albIdxMap = null;
  var ALBIDX_KEY = 'am-albidx:' + SESSION_SLOT;
  var albIdxAt = 0;
  function albIdxNorm(v) {
    return String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
  function albIdxLoad() {
    if (albIdxMap) return;
    try { albIdxMap = JSON.parse(coda.storage.get(ALBIDX_KEY, '{}')) || {}; }
    catch (e) { albIdxMap = {}; }
    if (typeof albIdxMap !== 'object' || !albIdxMap) albIdxMap = {};
  }
  function albIdxSet(name, artist, id) {
    name = String(name || '');
    id = String(id || '');
    if (!name || !/^\d+$/.test(id)) return;
    var key = albIdxNorm(name) + '|' + albIdxNorm(artist);
    albIdxLoad();
    var cur = albIdxMap[key];
    if (cur && cur.id === id) return;
    albIdxMap[key] = { id: id, n: name };
    if (Date.now() - albIdxAt < 4000) return;   // 一页几十首歌时别每条都整表落盘
    albIdxAt = Date.now();
    var keys = Object.keys(albIdxMap);
    if (keys.length > 1200) {
      var trimmed = {};
      for (var i = keys.length - 1000; i < keys.length; i++) trimmed[keys[i]] = albIdxMap[keys[i]];
      albIdxMap = trimmed;
    }
    try { coda.storage.set(ALBIDX_KEY, JSON.stringify(albIdxMap)); } catch (e) { }
  }
  function albIdxGet(name, artist) {
    name = String(name || '');
    if (!name) return null;
    albIdxLoad();
    return albIdxMap[albIdxNorm(name) + '|' + albIdxNorm(artist)] || null;
  }

  async function catalogFetch(kindSegment, id, query, prefer) {
    var sf = await storefront();
    // 已知归属区服的歌单，优先去它自己的区服取（一次就中，少两次 404 往返）
    var isArtist = /^artists(\/|$)/.test(String(kindSegment || ''));
    var artId = '';
    if (isArtist) {
      var mArt = String(kindSegment).match(/^artists\/([^/]+)/);
      artId = mArt ? mArt[1] : String(id || '');
    }
    var hint = kindSegment === 'playlists' && id ? catSfGet(id) : '';
    if (isArtist && artId) hint = artSfGet(artId);
    // 5.5.0：外区独占的专辑按「它在哪个区取到过」先问那个区，别从 cn 一路 404 过来
    var isAlbum = /^albums(\/|$)/.test(String(kindSegment || ''));
    if (isAlbum && id) hint = albSfGet(id) || hint;
    var order = [];
    // 2.4.21：收藏页来的请求只用国区（用户要求统一国区，不再港区兜底）
    if (prefer && prefer.length) {
      for (var pf = 0; pf < prefer.length; pf++) {
        if (prefer[pf] && order.indexOf(prefer[pf]) < 0) order.push(prefer[pf]);
      }
    }
    // 2.2.6：当前内容区**永远排第一**。以前是「已知归属区服」优先，那个记忆会跨区
    // 活着：在港区看过一次 A-List，切回国区再点同一条，还是去港区取那份，标题就是
    // 英文的「A-List Mandopop: Best of 2026」，卡片上却是国区的「A-List 国语流行」。
    // 现在的顺序是「本区 → 记过的归属区 → cn → us」，本区取不到才用别的区兜底，
    // 港区独有的歌单照样能打开，只是不再抢占本区。
    // 2.4.26：锁国区时国区排第一，内容区只当「国区没有这条」的兜底；
    // 没切区（或被 prefer 指定了国区）时维持原来的「本区 → 归属区 → cn → us」。
    // 5.0.10：**歌单详情不许被「锁国区」抢到国区去取**。
    // Apple 的编辑歌单同一个 id 在每个区都有一份、内容却是各区的（韩区「오늘의 히트곡」、
    // 国区「今日热门」共用 pl.f4d106…）。以前这里给 playlists 也套了「国区排第一」，
    // 结果韩区/美区点开自家歌单，进去看到的是国区那份歌单（王菲、周杰伦…），
    // 标题也变成国区的中文名——整页串味。曲目名要国区写法这件事由 libTracksLock
    // 按 isrc 改名解决，跟「去哪取这本歌单」是两码事，所以歌单永远本区优先。
    var lockFirst = detailLockOn() && kindSegment !== 'playlists';
    var head = lockFirst ? ['cn', hint, sf] : [sf, hint, 'cn'];
    head.concat(['us']).forEach(function (x) {
      if (x && order.indexOf(x) < 0) order.push(x);
    });
    if (isArtist) {
      for (var af = 0; af < ART_SF_FALLBACK.length; af++) {
        var one = ART_SF_FALLBACK[af];
        if (order.indexOf(one) < 0) order.push(one);
      }
    }
    // 5.5.0：专辑跟艺人一个待遇——外区独占的专辑（日区/港区/台区）用国区 id 一路
    // 404，宿主就报「这张专辑在当前地区不可用」。已知归属区服的直接插到最前面
    // （连「锁国区」也不抢它），不认识的再按常见区兜底；问过 404 的区会被负缓存
    // 排到队尾，所以最坏只在第一次多跳一两下。
    if (isAlbum && id) {
      if (hint && order.indexOf(hint) >= 0) {
        order = [hint].concat(order.filter(function (x) { return x !== hint; }));
      } else if (hint) {
        order.unshift(hint);
      }
      var ALB_SF_FALLBACK = ['us', 'jp', 'hk', 'tw', 'gb'];
      for (var ab = 0; ab < ALB_SF_FALLBACK.length; ab++) {
        var abOne = ALB_SF_FALLBACK[ab];
        if (order.indexOf(abOne) < 0) order.push(abOne);
      }
    }
    // 4.9.5：这条 id 在某个区服明确 404 过，就别每跳都拿它打头。
    // 真机实测（锁国区、周杰伦）：/v1/catalog/cn/artists/<id> 一次 404 要 1.0~1.1 秒，
    // 而 hk 那份 200 只要 50 毫秒——进一次艺人页 1.1 秒里几乎全是这发白等的 404，
    // 艺人歌曲列表也是同一笔。记 30 分钟的负缓存后，直接从已知能取到的区开问。
    // 只调顺序、不删候选：真在国区上架了，30 分钟后照旧会先问国区。
    var missKey = '';
    if (id && /^(playlists|albums|artists)$/.test(kindSegment)) missKey = kindSegment + '/' + id;
    else if (/^artists\/[^/]+/.test(kindSegment)) missKey = kindSegment + (id ? '/' + id : '');
    if (missKey) {
      var missSfs = sfMissGet(missKey);
      if (missSfs && missSfs.length) {
        var rest0 = order.filter(function (x) { return missSfs.indexOf(x) < 0; });
        var tail0 = order.filter(function (x) { return missSfs.indexOf(x) >= 0; });
        if (rest0.length) order = rest0.concat(tail0);
      }
    }
    var last = null;
    for (var i = 0; i < order.length; i++) {
      var path = '/v1/catalog/' + order[i] + '/' + kindSegment;
      if (id) path += '/' + id;
      try {
        var res = await apiRaw(path, { query: query });
        if (res.ok) {
          lastCatalogStorefront = order[i];
          // 5.6.0：跟随账号排第一，排到后面的区才取到＝账号区没有这条，日志要说清楚落到了哪个区
          if (i > 0) {
            try {
              logOnce('sfmove:' + kindSegment + ':' + (id || '') + ':' + order[i],
                '[区服] ' + kindSegment + (id ? (' ' + id) : '') + '：' + sfLabel(order[0]) + '没有，改用 ' + sfLabel(order[i]) + '取到',
                1800000);
            } catch (eSm) { }
          }
          // 2.4.26：锁国区时国区排第一，落到别人身上就说明国区没有这条，留一行给日志
          if (lockFirst && order[i] !== CN_SF) {
            try { lgWarn('AM 详情锁国区：' + kindSegment + (id ? (' ' + id) : '') + ' 国区没有，用 ' + order[i]); } catch (eLk6) { }
          }
          var text = '';
          try { text = await res.text(); } catch (e) { text = ''; }
          if (!text) return {};
          var parsed = {};
          try { parsed = JSON.parse(text); } catch (e) { parsed = {}; }
          // 只有真的取到条目才记「这条歌单属于这个区服」：空结果（下架/接口兜底）不算，
          // 否则一次空响应就把归属区服记成当前内容区，之后一直按错的区服去查。
          if (kindSegment === 'playlists' && id && dataList(parsed).length) catSfSet(id, order[i]);
          if (isArtist && artId && dataList(parsed).length) artSfSet(artId, order[i]);
          // 5.5.0：专辑取到了就记住它在哪个区，外区独占的那批下次一次就中
          if (isAlbum && id && dataList(parsed).length) albSfSet(id, order[i]);
          // 4.9.5：艺人详情在别的区取到，说明国区没有这个艺人——它的歌曲/专辑子列表
          // 在国区同样是 404（真机实测同一秒里连撞三发）。一并记上，省掉后面两次白等。
          if (kindSegment === 'artists' && artId && order[i] !== CN_SF && dataList(parsed).length) {
            sfMissMark('artists/' + artId + '/songs', CN_SF);
            sfMissMark('artists/' + artId + '/albums', CN_SF);
          }
          return parsed;
        }
        // 401/403 是会话问题，换成别的店面也没用，直接让宿主提示重新登录
        if (res.status === 401 || res.status === 403) {
          throw coda.sources.error('auth-required', 'Apple Music 登录已过期，请重新登录');
        }
        last = coda.sources.error('network', 'HTTP ' + res.status);
        // 404 = 这个区服确实没有这条，记进负缓存（按 kind/id 分开记）
        if (res.status === 404 && missKey) sfMissMark(missKey, order[i]);
        if (res.status !== 404) throw last;
      } catch (e) {
        if (e && e.code === 'auth-required') throw e;
        last = e;
      }
    }
    throw last;
  }

  var storefrontCache = null;
  // 2.0.0：搜索前缀换区。在搜索框里写「us 晴天」「jp: Ado」，或单写「jp」「auto」，
  // 就把之后所有目录请求切到那个区；「auto」回到跟随账号。宿主没有插件设置面板，
  // 搜索框是唯一能稳定拿到用户输入的地方，所以换区入口放在这里，零 UI 门槛。
  var REGION_OVERRIDE = '';
  // 2.2.6：换区序号。切一次 +1。异步请求回来时用它判断「我出发时那个区还在不在」，
  // 不在就把结果丢掉——否则港区发出、国区才回来的货架会被写进国区那份缓存。
  var regionEpoch = 0;
  var regionToastAt = 0; // 同区提示节流（宿主一次搜索会多次进搜索入口）
  var regionLoaded = false;
  var pluginHandle = null;
  var REGION_STORE_KEY = 'am-region:' + SESSION_SLOT;
  // 只认这张表里的区码（Apple 店面是两位小写），避免把「us」以外的两字母词误当区服
  var REGION_CODES = {
    cn: 1, hk: 1, mo: 1, tw: 1, us: 1, ca: 1, mx: 1, br: 1, ar: 1, cl: 1, co: 1, pe: 1,
    jp: 1, kr: 1, sg: 1, my: 1, th: 1, ph: 1, id: 1, vn: 1, in: 1,
    gb: 1, ie: 1, de: 1, fr: 1, it: 1, es: 1, nl: 1, be: 1, ch: 1, at: 1,
    se: 1, no: 1, dk: 1, fi: 1, pl: 1, cz: 1, pt: 1, gr: 1, tr: 1, ru: 1, ua: 1,
    il: 1, ae: 1, sa: 1, za: 1, au: 1, nz: 1
  };

  // 1.1.0：换区命令改中文，整句匹配（「换国区」「切到日区」「换港区 周杰伦」），
  // 只有以 换/切/改 开头且后面紧跟区名才算命令，普通搜索词不会被误判。
  var REGION_ZH = {
    '国区': 'cn', '中国区': 'cn', '大陆区': 'cn', '中国': 'cn', '大陆': 'cn',
    '中国大陆': 'cn', '内地': 'cn', '国内区': 'cn',
    '港区': 'hk', '香港区': 'hk', '香港': 'hk',
    '澳门区': 'mo', '澳门': 'mo',
    '台区': 'tw', '台湾区': 'tw', '台湾': 'tw',
    '美区': 'us', '美国区': 'us', '美国': 'us',
    '加区': 'ca', '加拿大': 'ca',
    '墨西哥': 'mx', '墨西哥区': 'mx', '巴西': 'br', '巴西区': 'br',
    '阿根廷': 'ar', '智利': 'cl', '哥伦比亚': 'co', '秘鲁': 'pe',
    '日区': 'jp', '日本区': 'jp', '日本': 'jp',
    '韩区': 'kr', '韩国区': 'kr', '韩国': 'kr',
    '新区': 'sg', '新加坡区': 'sg', '新加坡': 'sg',
    '马区': 'my', '马来西亚': 'my', '马来西亚区': 'my',
    '泰区': 'th', '泰国': 'th', '泰国区': 'th',
    '菲区': 'ph', '菲律宾': 'ph', '菲律宾区': 'ph',
    '印尼区': 'id', '印尼': 'id', '印度尼西亚': 'id',
    '越区': 'vn', '越南': 'vn', '越南区': 'vn',
    '印度区': 'in', '印度': 'in',
    '英区': 'gb', '英国区': 'gb', '英国': 'gb',
    '爱尔兰': 'ie', '德区': 'de', '德国区': 'de', '德国': 'de',
    '法区': 'fr', '法国区': 'fr', '法国': 'fr',
    '意区': 'it', '意大利': 'it', '意大利区': 'it',
    '西区': 'es', '西班牙': 'es', '西班牙区': 'es',
    '荷区': 'nl', '荷兰': 'nl', '荷兰区': 'nl',
    '比利时': 'be', '瑞士': 'ch', '奥地利': 'at', '瑞典': 'se', '挪威': 'no',
    '丹麦': 'dk', '芬兰': 'fi', '波兰': 'pl', '捷克': 'cz', '葡萄牙': 'pt',
    '希腊': 'gr', '土区': 'tr', '土耳其': 'tr', '土耳其区': 'tr',
    '俄区': 'ru', '俄罗斯': 'ru', '俄罗斯区': 'ru', '乌克兰': 'ua',
    '以色列': 'il', '阿联酋': 'ae', '沙特': 'sa', '南非': 'za',
    '澳区': 'au', '澳大利亚': 'au', '澳洲': 'au', '新西兰': 'nz',
  };
  var REGION_ZH_KEYS = (function () {
    var keys = [];
    for (var k in REGION_ZH) if (Object.prototype.hasOwnProperty.call(REGION_ZH, k)) keys.push(k);
    keys.sort(function (a, b) { return b.length - a.length; });  // 长名优先，避免「中国区」被「中国」截断
    return keys;
  })();
  // 1.1.0：命令以中文为主，前缀「换/切/改」可省。
  // 1.6.0：只认「光秃秃的区名」——「国区」「换港区」「美区」；区名后面跟了任何内容
  //   （「国区 周杰伦」「港区陈奕迅」）都按普通搜索处理，不再切区。
  //   全名（美国/日本/香港…）不带「区」字时，必须带「换/切/改」前缀才算命令。
  var REGION_ZH_RE = new RegExp('^(切换成|切换到|切到|切换|换到|换回|改到|改成|换|切|改)?(' + REGION_ZH_KEYS.join('|') + ')([\\s\\S]*)$');
  function parseRegionCommandZh(keyword) {
    var s = String(keyword == null ? '' : keyword).trim();
    if (!s) return null;
    // 回到跟随账号
    if (/^(?:换回|回到|恢复|切回)?\s*(?:跟随(?:账号|帐号|本号|地区)?|自动(?:区|地区)?|账号地区|帐号地区|auto)$/i.test(s)) {
      return { sf: '', rest: '' };
    }
    var m = REGION_ZH_RE.exec(s);
    if (!m) return null;
    var verb = m[1] || '';
    var name = m[2];
    var tail = m[3] || '';
    var sf = REGION_ZH[name];
    if (!sf || !REGION_CODES[sf]) return null;
    var isZone = /区$/.test(name);                                 // 国区/港区/日区… 可直连关键词
    if (!tail) {
      // 「日区」「换美国」＝只切区；裸「日本」「美国」仍当普通搜索词
      return (isZone || verb) ? { sf: sf, rest: '' } : null;
    }
    // 1.6.0：去掉「区名+关键词」的混合写法（「国区周杰伦」「港区陈奕迅」），
    // 区名后面只要还有别的内容就按普通搜索走，不再偷切区。
    return null;
  }

  function regionLoad() {
    if (regionLoaded) return;
    regionLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(REGION_STORE_KEY, 'null'));
      if (saved && saved.sf && /^[a-z]{2}$/.test(saved.sf) && REGION_CODES[saved.sf]) REGION_OVERRIDE = saved.sf;
    } catch (e) { /* 存坏了就当没设过 */ }
  }
  /**
   * 解析搜索词开头的区服前缀：返回 { sf, rest } 或 null。
   * 1.1.0：以中文区名为准（「国区 周杰伦」「港区刘德华」「跟随」）；
   * 冒号写法的两位区码（「jp: Ado」）保留作兼容；空格写法和「裸两位字母」已移除，
   * 因为搜「in the end」「my love」「us」这类词会被误判成换区。
   */
  function parseRegionPrefix(keyword) {
    var s = String(keyword == null ? '' : keyword).trim();
    if (!s) return null;
    var zh = parseRegionCommandZh(s);
    if (zh) return zh;
    var m = /^(auto|自动)(?:\s*[:：]\s*|\s+|$)([\s\S]*)$/i.exec(s);
    if (m) return { sf: '', rest: String(m[2] || '').trim() };
    // 英文店面码统一带斜杠：/jp、/hk、/cn 歌名 —— 带斜杠就不可能和歌名撞车。
    // 不带斜杠的「us 晴天」「jp: Ado」一律按普通搜索处理，不再提示：
    // 「in the end」「no time to die」的首词本身就是区码，按空格识别必然误伤。
    m = /^[\/／]\s*([a-zA-Z]{2})(?![a-zA-Z])\s*[:：]?\s*([\s\S]*)$/.exec(s);
    if (m) {
      var c1 = m[1].toLowerCase();
      if (REGION_CODES[c1]) return { sf: c1, rest: m[2].trim() };
      return null;
    }
    return null;
  }
  /** 切区：写盘 + 作废跟区服绑定的缓存（资料库缓存是账号维度，一律不动） */
  // 结论（1.0.7 / 1.0.8 两轮真机实测）：插件侧没有任何手段让宿主丢掉排行榜缓存。
  //   · changed() 只把源描述原样重发 —— 不重取；
  //   · 描述里塞 x.region.<sf> 私有能力 —— 不重取；
  //   · 临时摘掉再挂回 coda.charts@1 —— 不重取。
  // 宿主只在 App 启动、插件安装/更新、插件重载（停用→启用）时重拉 toplists。
  // 所以插件端只做两件事：切区后把自有缓存作废，并让榜单卡标题带区服前缀自证新旧。
  function regionSet(sf) {
    sf = String(sf || '').toLowerCase();
    if (sf && !REGION_CODES[sf]) return REGION_OVERRIDE;
    REGION_OVERRIDE = sf;
    regionLoaded = true;
    regionEpoch++;
    try { coda.storage.set(REGION_STORE_KEY, JSON.stringify({ sf: sf, at: Date.now() })); } catch (e) { }
    // 目录类缓存必须跟着作废，否则切区后先看到上一个区的歌单/联想
    try { plDetailCache = {}; plDetailKeys = []; } catch (e) { }
    try { browseCache = null; } catch (e) { }
    try { suggestCache = {}; } catch (e) { }
    try { searchCache = {}; } catch (e) { }
    // 2.2.6：只清上面这四个不算换区。落盘的歌单详情（6 小时）、探索分行、榜单、
    // 分类货架、艺人/歌手 id 记忆全都还带着上一个区的语言和对象，重启都洗不掉。
    // 这里做一次彻底复位：账号维度的东西（资料库镜像、收藏、登录凭证）一律不动。
    try { regionSwitchReset(); } catch (eRS) { }
    // 2.2.5：收藏（喜爱歌曲）是账号维度的，但它的读取依赖资料库索引；换区瞬间若被
    // 40015 绊了一下，旧实现会把「0 首」当权威结果缓存住，切回来星还是空心。
    // 换区就作废收藏缓存、撤掉权限黑名单，并立刻按新结论重取一次。
    try { favCache = null; } catch (eF) { }
    try { cloudLibraryDenied = false; cloudLibraryDeniedAt = 0; libDenyClear(); } catch (eD) { }
    // 2.2.6：换区后宿主会立刻重拉首页/探索/资料库，收藏这一发稍等一下再走，
    // 别和首屏那几发撞在一起把 Apple 撞出 429。
    try {
      setTimeout(function () { try { refreshFavorite(false).catch(function () { }); } catch (e) { } }, 700);
    } catch (eR) { try { refreshFavorite(false).catch(function () { }); } catch (e2) { } }
    try { if (pluginHandle && pluginHandle.changed) pluginHandle.changed(); } catch (e) { }
    return REGION_OVERRIDE;
  }
  /* 2.2.6：换区复位。按「这个键会不会把上一个区的对象带回来」来划：
   *   · 详情缓存 / 探索分行 / 艺人 id 记忆 / 榜单 / 分类货架 —— 清；
   *   · 资料库镜像、喜爱歌曲、登录凭证、账号区、歌单别名表（按区服分键） —— 不动。 */
  function regionSwitchReset() {
    try { resetCaches(); } catch (e0) { }
    try { plDetailCache = {}; plDetailKeys = []; } catch (e1) { }
    try { plSeenIds = {}; pl404Miss = {}; } catch (e2) { }
    try { lastCatalogStorefront = ''; } catch (e3) { }
    try { plDiskPurge(); } catch (e4) { }
    try {
      if (typeof coda.storage.keys === 'function') {
        var all = coda.storage.keys() || [];
        for (var i = 0; i < all.length; i++) {
          var k = String(all[i] || '');
          // 探索分行只存了「行标题 + id」，没有区服标签，换区留着就是上一个区的分类
          if (k === 'am-explore-rows' || k.indexOf('am-explore-rows:') === 0) {
            try { coda.storage.remove(k); } catch (e5) { }
          }
        }
      } else {
        try { coda.storage.remove('am-explore-rows'); } catch (e6) { }
      }
    } catch (e7) { }
  }
  // 1.6.8：指令词统一可带前缀「⌘」。多个插件同时开着时，别的插件的联想词
  // 不会长成「⌘xxx」这个形状，撞不上、也不会被同名去重吃掉；手打不加前缀照旧认。
  var CMD_MARK = '\u2318';
  function cmdStrip(raw) {
    return String(raw == null ? '' : raw).replace(/^[\s\u2318\uFF1E>\u25B8\u2022\u00B7]+/, '').trim();
  }
  function cmdChips(list) {
    var out = [];
    for (var ci0 = 0; ci0 < list.length; ci0++) out.push(CMD_MARK + list[ci0]);
    return out;
  }
  // 纯指令词：四个搜索入口都返回空，页面不会在最后挂一堆无关的专辑 / 歌单 / 艺人
  var CMD_ONLY_RE = /^(菜单|教程|菜单\s*[1-9]|教程\s*[1-9]|指令|命令|指令列表|命令列表|菜单列表|帮助菜单|玩法|帮助|换区|区服|区服列表|换区列表|换区帮助|区服帮助|换区命令|切区|区名|跟随|开狂暴|关狂暴|狂暴开关|狂暴模式|封面|封面画质|封面清晰度|封面大小|高清封面|封面高清|封面标准|封面省流|开翻唱|关翻唱|翻唱开关|翻唱兜底|开模糊|关模糊|模糊开关|模糊匹配|翻唱模糊|同步资料库|资料库同步|重建资料库|刷新资料库|同步歌单|重建歌单|缓存|缓存占用|占用|容量|本地收藏|本地缓存|本地容量|存储占用|本地占用|容量占用|qq登录|登录qq|qq音乐登录|qq扫码登录|扫码登录qq|登录qq音乐|qq登录页|qq状态|qq登录状态|qq账号|qqid|退出qq|qq退出|qq登出|清除qq|qq清除|qq注销)$/;
  // 3.10.0：YouTube 登录（把登录态存进钥匙串，取流带着走）
  var YTM_CMD_FLAT_RE = /^(youtube登录|登录youtube|yt登录|登录yt|ytmusic登录|登录ytmusic|youtubemusic登录|登录youtubemusic|ytm登录|登录ytm)$/;
  // 3.8.3：匹配自检（真机上「候选 0」到底是平台没有，还是被门挡了）
  var MATCH_CMD_RE = /^测匹配\s*([\s\S]*)$/;
  var QQ_CMD_FLAT_RE = /^(qq登录|登录qq|qq音乐登录|qq扫码登录|扫码登录qq|登录qq音乐|qq登录页|qq状态|qq登录状态|qq账号|qqid|退出qq|qq退出|qq登出|清除qq|qq清除|qq注销)$/;
  function isCmdOnlyQuery(keyword) {
    var s = cmdStrip(keyword);
    if (!s) return false;
    if (CMD_ONLY_RE.test(s)) return true;
    // 「QQ 登录」中间带空格，正则里是连写；这里按去掉空格再判一遍
    var flat = s.replace(/\s+/g, '').toLowerCase();
    if (QQ_CMD_FLAT_RE.test(flat)) return true;
    if (YTM_CMD_FLAT_RE.test(flat)) return true;
    if (MATCH_CMD_RE.test(s)) return true;
    var bare = localNorm(s);
    if (bare === '缓存') return true;
    if (localGroupOf(bare)) return true;
    return false;
  }

  /** 搜索入口统一处理前缀：返回去掉前缀后的关键词 */
  function regionTakePrefix(keyword) {
    regionLoad();
    var p = parseRegionPrefix(cmdStrip(keyword));
    if (!p) return keyword;
    var before = REGION_OVERRIDE;
    var after = regionSet(p.sf);
    var label = after ? regionLabel(after) : (FORCE_STOREFRONT ? regionLabel(FORCE_STOREFRONT) : '跟随账号地区');
    try { lgWarn('[区服] 内容区=' + (after || '跟随账号') + '（搜索前缀）'); } catch (e) { }
    try {
      // 一次搜索宿主会连调几次搜索入口，同一句提示只弹一次，别刷屏
      if (!after) {
        if (Date.now() - regionToastAt > 2500) {
          regionToastAt = Date.now();
          coda.ui.toast('已回到跟随账号地区');
        }
      } else if (before !== after) {
        regionToastAt = Date.now();
        coda.ui.toast('已切到' + label + '：搜索、歌单、专辑都按此区；推荐/探索/排行榜是宿主页缓存，要重启 App 或把插件停用→启用一次才会整页刷成新区');
      } else if (Date.now() - regionToastAt > 2500) {
        regionToastAt = Date.now();
        coda.ui.toast('内容区仍是' + label);
      }
    } catch (e) { /* 没有 toast 也不影响切区 */ }
    return p.rest;
  }
  // 1.6.6：店面答案落盘 + 在途合并（见 storefront()），冷启动少一次 0.5 秒往返
  var storefrontLoaded = false;
  var storefrontInflight = null;
  var STOREFRONT_TTL_MS = 24 * 60 * 60 * 1000;

  // 没登录（或店面接口抖了）时拿不到账号地区，只能猜：
  // 之前一律回落 'us'，中文用户未登录就看到美区榜单（全是英文圣诞歌）。
  // 先看宿主语言，实在没有就按本插件的主要用户群给中国区；登录后会走真实店面。
  function guessedStorefront() {
    var lang = '';
    try {
      lang = String(coda.locale || coda.language || coda.systemLocale || '').toLowerCase();
    } catch (e) { lang = ''; }
    if (!lang) {
      // 宿主没给语言时再看运行时的两条线索：Intl 的区域、WebView 的 navigator
      try {
        if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
          lang = String(Intl.DateTimeFormat().resolvedOptions().locale || '').toLowerCase();
        }
      } catch (e) { lang = ''; }
    }
    if (!lang) {
      try {
        if (typeof navigator !== 'undefined' && navigator && navigator.language) {
          lang = String(navigator.language).toLowerCase();
        }
      } catch (e) { lang = ''; }
    }
    if (!lang) return 'cn';
    if (lang.indexOf('zh') === 0) return 'cn';
    if (lang.indexOf('ja') === 0) return 'jp';
    if (lang.indexOf('ko') === 0) return 'kr';
    if (lang.indexOf('de') === 0) return 'de';
    if (lang.indexOf('fr') === 0) return 'fr';
    if (lang.indexOf('es') === 0) return 'es';
    if (lang.indexOf('en') === 0) return 'us';
    return 'cn';
  }

  // 5.6.0：区服名。日志里只写 cn/us 看不出是哪个区，跟随账号落到哪个区要一眼能认。
  var SF_NAMES = {
    cn: '国区', hk: '港区', tw: '台区', mo: '澳门', jp: '日区', kr: '韩区',
    sg: '新加坡', my: '马来西亚', th: '泰国', id: '印尼', ph: '菲律宾', vn: '越南',
    us: '美区', ca: '加拿大', mx: '墨西哥', br: '巴西', gb: '英区', de: '德国',
    fr: '法国', it: '意大利', es: '西班牙', nl: '荷兰', au: '澳洲', nz: '新西兰',
    ru: '俄罗斯', tr: '土耳其', in: '印度', ae: '阿联酋', sa: '沙特', za: '南非'
  };
  function sfLabel(sf) {
    var k = String(sf || '').trim().toLowerCase();
    if (!k) return '未知';
    var n = SF_NAMES[k];
    return n ? (n + '(' + k + ')') : k;
  }
  /** 5.6.0：跟随到哪个区服，日志里留一行。同一句 10 分钟内只打一次，别把日志刷满。 */
  function sfNote(how, sf) {
    try {
      var lab = sfLabel(sf);
      logOnce('sf:' + how + ':' + lab, '[区服] ' + how + '=' + lab, 600000);
    } catch (eSF) { }
  }

  async function storefront() {
    regionLoad();
    if (REGION_OVERRIDE) {                     // 2.0.0：搜索前缀指定过区服就以它为准
      sfNote('跟随搜索前缀指定', REGION_OVERRIDE);
      return REGION_OVERRIDE;
    }
    if (FORCE_STOREFRONT) {
      sfNote('跟随强制指定', FORCE_STOREFRONT);
      return FORCE_STOREFRONT;
    }
    if (storefrontCache) {
      sfNote('跟随账号区服', storefrontCache);
      return storefrontCache;
    }
    if (!hasSession()) {                        // 没登录就没有账号地区，别去撞 401
      var gsf = guessedStorefront();
      sfNote('未登录，按系统语言推测', gsf);
      return gsf;
    }
    // 1.6.6 提速：账号地区一次登录只可能变一次，没必要每次冷启动都花 0.5 秒去问。
    // 上次的答案存进插件存储，24 小时内先用着；真答案在后台悄悄核对一次。
    if (!storefrontLoaded) {
      storefrontLoaded = true;
      try {
        var saved = JSON.parse(coda.storage.get(storefrontPersistKey(), 'null'));
        if (saved && saved.id && Date.now() - (saved.at || 0) < STOREFRONT_TTL_MS) {
          storefrontCache = String(saved.id);
          sfNote('跟随账号区服（本机缓存）', storefrontCache);
          setTimeout(function () { storefrontRefresh().catch(function () {}); }, 2000);
          return storefrontCache;
        }
      } catch (e) { /* 存的东西坏了就当没有 */ }
    }
    return storefrontRefresh();
  }

  function storefrontPersistKey() {
    return 'am-sf:' + SESSION_SLOT;
  }

  /** 真问一次店面；同一时刻只发一条，登录后好几个能力同时要地区不会各问一次。 */
  function storefrontRefresh() {
    if (storefrontInflight) return storefrontInflight;
    storefrontInflight = (async function () {
      try {
        var me = await api('/v1/me/storefront');
        var id = me.data && me.data[0] && me.data[0].id;
        if (id) {
          storefrontCache = id;
          sfNote('跟随账号区服（登录态）', id);
          try { coda.storage.set(storefrontPersistKey(), JSON.stringify({ id: id, at: Date.now() })); } catch (e) { }
          return id;
        }
      } catch (e) {
        // 网络抖一下不该把整场会话锁死在某个区（内容会全套 404）：失败只兜底这一次，不写缓存
        try { sfNote('跟随账号区服失败，按系统语言推测', guessedStorefront()); } catch (eG) { }
      } finally {
        storefrontInflight = null;
      }
      return storefrontCache || guessedStorefront();
    })();
    return storefrontInflight;
  }

  // ---- mapping -------------------------------------------------------------

  /* 5.3.0 封面取图：一个尺寸，全站共用。
     宿主（Coda 0.1.8-beta2）取图只做一件事——在 URL 后面拼 ?param=NxN，mzstatic 完全
     不认这个参数，所以「宿主想要多大的图」根本传不进来，插件写进路径里的 {w}x{h} 才是
     真实下载尺寸。而宿主判断这个 N 的方式是「这块 UI 多宽」：
       · 播放页 / 正在播放大封面 NowPlayingArtworkStore → 1536
       · 锁屏、车机                                      → 1024
       · 列表行 TrackList                                → 96 / 160
       · 封面流、详情页头图                              → 768 / 384
     播放页那张就是 Track.album.picUrl，而 album.picUrl 就是这首歌的 coverUrl 原样搬过去
     （PlatformCatalogStore.register），**和列表行是同一个字符串，宿主没有任何一个「播放页
     专用封面」字段**。所以：给 400/600 就一定在播放页被放大 2~3.8 倍糊掉（5.2.x 的实际
     症状），想清晰只能按播放页的尺寸给。
     反过来说，全站统一成同一个尺寸还有个好处——同一张封面在列表里下过一次，播放页、
     锁屏、详情页全部直接命中图片缓存，不再各下一份。
     5.5.0 提速：尺寸既然是硬指标（播放页必须够大），就从**编码**上省——mzstatic 同一个
     路径把 .jpg 换成 .webp 就是同一张 1200px 图的 WebP 编码（实测 385KB → 145KB，-62%，
     像素与画质肉眼无差；宿主走 ImageIO 解码，iOS 16 起原生支持 WebP）。列表一屏 20 张
     从 7.7MB 降到 2.9MB，出图明显更快，播放页仍然是 1200 不糊。
     实测各档（webp / 旧 jpg）：400 = 29KB/75KB、600 = 57KB/149KB、700 = 74KB/196KB、
     1000 = 116KB/303KB、1200 = 145KB/386KB、1400（母版上限）= 176KB。 */
  var COVER_KEY = 'am-cover-px';
  var COVER_MODES = [1400, 1200, 700, 400];
  function coverModeName(px) {
    return px >= 1400 ? '原画' : (px >= 1200 ? '高清' : (px >= 700 ? '标准' : '省流'));
  }
  function coverPx() {
    var v = 0;
    try { v = parseInt(coda.storage.get(COVER_KEY, ''), 10) || 0; } catch (e) { v = 0; }
    if (COVER_MODES.indexOf(v) < 0) v = 1200;
    return v;
  }

  /** 5.5.0：mzstatic 的同一路径支持 .webp 编码，体积约为 jpg 的 38%，像素不变。
   *  只对 mzstatic 换扩展名——别的图床未必认 .webp，换了就是 404。 */
  function artworkWebp(u) {
    if (!/mzstatic\.com/i.test(u)) return u;
    if (/\.webp(\?|$)/i.test(u)) return u;
    return u.replace(/\.(jpe?g|png)(\?|$)/i, '.webp$2');
  }

  // Resolve an AM artwork object. The URL template carries {w}x{h} size, an
  // optional literal SC.<CODE>. server-crop recipe, {c} crop style (read from
  // the artwork's own cropStyle, e.g. sr) and {f} extension. Substituting the
  // wrong crop (bb) makes mzstatic return a thin 150px banner instead of a
  // square; the SC recipe segment must be preserved, not stripped.
  // px 参数只为兼容旧调用点，实际尺寸一律取 coverPx()：尺寸不一致会让同一张封面
  // 在列表和播放页各存一份，还会让播放页拿到小图。
  function resolveArtwork(aw) {
    if (!aw) return undefined;
    var dict = aw.dictionary || aw;
    var url = dict && dict.url;
    if (!url) return undefined;
    var u = url.split('?')[0];
    var crop = aw.cropStyle || 'bb';
    var n = coverPx();
    var sz = String(n) + 'x' + String(n);
    var ext = /mzstatic\.com/i.test(u) ? 'webp' : 'jpg';
    if (/SC\.[A-Za-z0-9_]+/.test(u)) {
      // SC 裁切配方已经在路径里，尺寸之外还要把残留的 {c} 补掉，否则地址里会留一个字面占位符
      u = u.replace(/\{w\}x\{h\}/, sz).replace(/\{c\}/g, crop).replace(/\{f\}/g, ext);
    } else {
      u = u.replace(/\{w\}x\{h\}/, sz).replace(/\{c\}/g, crop).replace(/\{f\}/g, ext);
    }
    // 模板里已经写死 400x400bb.jpg 的那种（艺人头像、编辑头像常见），只换扩展名不换尺寸
    return artworkWebp(u);
  }

  /** 1.6.1：只有纯数字才是目录艺人 id。资料库那套 r.xxx 在艺人页一律查不到，
   *  以前留着它，宿主就当「这个歌手有 id」去跳，结果点了没反应。 */
  function catalogArtistId(v) {
    var t = String(v || '').trim();
    // 5.6.1：'0' 是宿主的「没有 id」占位（ArtistRef.id == 0 表示只有名字）。
    // 以前 /^\d+$/ 认它，于是点进去就拿 artists/0 打一发 404，报「这个艺人在当前地区不可用」。
    if (!/^\d+$/.test(t) || t === '0') return '';
    return t;
  }

  /* ===== 5.5.1：名字兜底 id（跳转的最后一道保险）=========================
   * 宿主的规则是硬的：歌手名要带一个非 0 的艺人 id 才渲染成可点，专辑要带一个非 0 的
   * 专辑 id 才让封面/专辑名可点。而 AM 有一整类曲目（跨区独占、外区歌单里的曲目、
   * 多艺人合名、资料库旧条目）无论补多少次都拿不到目录 id —— 那些行的歌手名和封面
   * 于是永远是死文字，用户在播放页只能看到「前往专辑」，没有「前往歌手」。
   * 这里给「只有名字」的歌手/专辑发一个**名字 id**：宿主照常跳，插件在打开这一页时
   * 按名字现查目录；查得到就走真实艺人页/专辑页，查不到就按名字搜歌拼一页
   * （有歌可听、能播），从此不存在「点了没反应」。 */
  var SYNTH_ARTIST = 'am-an:';
  var SYNTH_ALBUM = 'am-al:';
  var SYNTH_SEP = '\u0001';
  function synthArtistId(name) {
    var n = String(name || '').trim();
    return n ? SYNTH_ARTIST + n : '';
  }
  function synthArtistName(id) {
    var s = String(id || '');
    return s.indexOf(SYNTH_ARTIST) === 0 ? s.slice(SYNTH_ARTIST.length) : '';
  }
  function synthAlbumId(name, artistName) {
    var n = String(name || '').trim();
    return n ? SYNTH_ALBUM + n + SYNTH_SEP + String(artistName || '').trim() : '';
  }
  function synthAlbumParts(id) {
    var s = String(id || '');
    if (s.indexOf(SYNTH_ALBUM) !== 0) return null;
    var rest = s.slice(SYNTH_ALBUM.length);
    var i = rest.indexOf(SYNTH_SEP);
    return i < 0 ? { name: rest, artist: '' } : { name: rest.slice(0, i), artist: rest.slice(i + 1) };
  }
  /** 5.5.1：合唱曲的艺人名是「周杰伦, 言承旭 & 五月天 阿信」这种合并串，整串既不是一个
   *  真人也不是一个真名，拿去目录认必然空手（表现就是点了没反应）。这里只按最稳的几个
   *  分隔符拆（逗号、顿号、&、feat./ft.、with、×），空格和「x」不拆（"五月天 阿信"、
   *  "Charli xcx" 不能被拆坏）；拆出来 2~6 段才算候选，真正是否采用由调用方验证。 */
  function splitArtistNames(nm) {
    var s = String(nm || '').trim();
    if (!s) return [];
    var parts = s.split(/\s*,\s*|\s*、\s*|\s*&\s*|\s+feat\.?\s+|\s+ft\.?\s+|\s+with\s+|\s*×\s*/i);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = String(parts[i] || '').trim();
      if (!p || p.length < 2 || p === '&' || p === '·') continue;
      if (p.length > 40) return [];
      if (out.indexOf(p) < 0) out.push(p);
    }
    return out.length > 1 && out.length <= 6 ? out : [];
  }
  /** 5.5.1：专辑名尾部的「 - Single / - EP / - Live」这些是 Apple 自己加的后缀，
   *  换个区服可能就没有（或者写成别的写法），认专辑时再拿去掉后缀的名字兜一次。 */
  function albumNameCore(nm) {
    var s = String(nm || '').trim();
    var core = s.replace(/\s+-\s+(Single|EP|Live|Deluxe( Edition)?|Remaster(ed)?|Bonus Track(s)?)\s*$/i, '').trim();
    return core && core !== s ? core : '';
  }
  /** 名字 id 也算「有 id」（宿主眼里可点），但补全逻辑只认纯数字，抓到真 id 就替换掉 */
  function anyArtistId(v) {
    var s = String(v || '');
    return catalogArtistId(s) || (s.indexOf(SYNTH_ARTIST) === 0 ? s : '');
  }
  /* 5.5.1：合唱合名的拆分结果（整串名字 → 拆出来的歌手名数组），落盘 7 天。
   *  ☆ 为什么要在构造行的时候就拆（同步），而不是等补全跑完：宿主把队列里的曲目做成
   *  快照后不再重读 catalog，用户点歌那一刻行里是几歌手，播放页就永远只认几个。
   *  拆名若靠异步补全，慢几百毫秒就赶不上快照 —— 真机上就出现「前往歌手只有一个、
   *  名字还是整串」。这里先按缓存判断（认得两个及以上才拆），命中就是 0 耗时。 */
  var JOINSPLIT_KEY = 'am-artsplit:' + SESSION_SLOT;
  var JOINSPLIT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var joinSplitMap = {};
  var joinSplitLoaded = false;
  var joinSplitSavedAt = 0;
  function joinSplitLoad() {
    if (joinSplitLoaded) return;
    joinSplitLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(JOINSPLIT_KEY, 'null'));
      if (saved && saved.m && Date.now() - (saved.at || 0) < JOINSPLIT_TTL_MS) {
        var ks = Object.keys(saved.m);
        for (var i = 0; i < ks.length; i++) if (saved.m[ks[i]] && saved.m[ks[i]].length) joinSplitMap[ks[i]] = saved.m[ks[i]];
      }
    } catch (e) { /* 存坏了当没有 */ }
  }
  function joinSplitSave(force) {
    try {
      if (!force && Date.now() - joinSplitSavedAt < 5 * 1000) return;
      joinSplitSavedAt = Date.now();
      var keys = Object.keys(joinSplitMap);
      if (keys.length > 400) {
        var cut = {};
        for (var i = 0; i < keys.length && i < 400; i++) cut[keys[i]] = joinSplitMap[keys[i]];
        joinSplitMap = cut;
      }
      coda.storage.set(JOINSPLIT_KEY, JSON.stringify({ at: Date.now(), m: joinSplitMap }));
    } catch (e) { }
  }
  /** 记一条拆名结果（只存名字，id 每次按当前缓存现取，认到真 id 就自动升级） */
  function joinSplitRemember(name, parts) {
    var nm = String(name || '').trim();
    if (!nm || !parts || parts.length < 2) return;
    joinSplitLoad();
    joinSplitMap[nm] = parts.slice(0, 6);
    joinSplitSave(true);
  }
  /** 同步取拆名结果：缓存命中直接用；没命中就看缓存里已经认得几个 ——
   *  拆开后有两个以上名字认得（有目录 id）才拆，避免把「伍佰 & China Blue」
   *  「Earth, Wind & Fire」这种正常名字拆坏。 */
  function joinSplitGet(name) {
    var nm = String(name || '').trim();
    if (!nm) return null;
    joinSplitLoad();
    var parts = joinSplitMap[nm];
    if (!parts) {
      // 5.5.2：不再要求「先认得两个歌手」——这条门槛在真机上几乎永远不满足（新装、
      // 换号、缓存过期），于是首播那一刻行里还是整串，播放页就只能列出一个歌手。
      // 名字兜底这条路径本来就只服务「没有 relationships、也就没有真 id」的行，
      // 而真组合（伍佰 & China Blue、Earth, Wind & Fire 这些）在目录里是有条目的，
      // 关系里带真 id 时压根不会走到这里，所以直接拆是安全的。
      var cand = splitArtistNames(nm);
      if (cand.length < 2) return null;
      parts = cand;
      joinSplitRemember(nm, parts);
    }
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = String(parts[i] || '').trim();
      if (!p) continue;
      out.push({ id: artistIdByName[p] || synthArtistId(p), name: p });
    }
    return out.length > 1 ? out : null;
  }
  function nameFallbackArtists(list) {
    var arr = list || [];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var a = arr[i];
      if (!a) continue;
      if (a.name && !anyArtistId(a.id)) {
        // 只有「没有真 id、只剩一串名字」的行才拆：关系里带真 id 的组合乐队
        // （Chase & Status、伍佰 & China Blue）原样保留，不会被拆成两半
        var sp = joinSplitGet(a.name);
        if (sp) { for (var j = 0; j < sp.length; j++) out.push(sp[j]); continue; }
      }
      if (!a.name || !anyArtistId(a.id)) {
        if (!a.name) { out.push(a); continue; }
        a.id = synthArtistId(a.name);
      }
      out.push(a);
    }
    return out;
  }

  function relArtists(item) {
    var rel = item.relationships && item.relationships.artists && item.relationships.artists.data;
    if (rel && rel.length) {
      return nameFallbackArtists(artFillNames(rel.map(function (a) {
        return { id: catalogArtistId(a.id), name: (a.attributes && a.attributes.name) || '' };
      })));
    }
    var name = item.attributes && item.attributes.artistName;
    var outName = nameFallbackArtists(artFillNames(name ? [{ id: '', name: name }] : []));
    // 5.5.3 遥测：合名串本该被拆成多个歌手，万一还是只剩一个，日志里留一条痕迹，
    // 下一轮真机日志就能直接指到「哪一行没拆、名字长什么样」，不用再靠猜。
    try {
      if (name && outName.length < 2) {
        var spMiss = splitArtistNames(name);
        if (spMiss.length > 1) joinMissNote(name, outName);
      }
    } catch (eJM) { }
    return outName;
  }

  /** 5.5.3：合名没拆开的痕迹（同名 10 分钟内只记一条，最多记 12 条，避免刷屏） */
  var __joinMissAt = Object.create(null);
  var __joinMissN = 0;
  function joinMissNote(name, outName) {
    var nm = String(name || '');
    var now = Date.now();
    if (__joinMissAt[nm] && now - __joinMissAt[nm] < 600000) return;
    if (__joinMissN >= 12 && !__joinMissAt[nm]) return;
    __joinMissAt[nm] = now;
    __joinMissN++;
    lgWarn('AM 合名未拆：' + nm + ' → ' + outName.length + ' 个 [' +
      outName.map(function (x) { return (x && x.name) + '#' + (x && x.id); }).join(' | ') + ']');
  }

  /** 5.2.1：艺人名→目录 id 的缓存（30 天落盘）在 relArtists 这里就用上。
   *  以前只有 hydrateArtistIds 会用缓存补 id，而「喜爱歌曲」「歌单页」这些
   *  根本不走补全的列表，行里的 artists 全是空 id —— 宿主拿不到 id 就不渲染
   *  可点的歌手名，一点反应都没有。放在最底层构造处补齐，任何列表都受益，
   *  且命中缓存是同步的，不花一次请求。 */
  function artFillNames(list) {
    var arr = list || [];
    if (!arr.length) return arr;
    try { artNameLoadSaved(); } catch (eLd) { /* 读不到就按原样 */ }
    for (var i = 0; i < arr.length; i++) {
      var a = arr[i];
      if (!a || catalogArtistId(a.id) || !a.name) continue;
      // 5.5.1：合名串不填整串 id——老缓存里可能存着「整串 → 第一个歌手」的错误映射，
      // 填上去这行就永远拆不开了（真机「前往歌手只有一个」就是这么来的）
      if (splitArtistNames(a.name).length > 1) continue;
      var hit = artistIdByName[a.name];
      if (hit) a.id = String(hit);
    }
    return arr;
  }

  /** 宿主点歌手名跳艺人页，靠的是 song.artists[].id。AM 的 search 结果、
   *  歌单/专辑里的 tracks、资料库曲目都只带 artistName（名字），不带 artists
   *  关系，所以点歌手名没反应。这里按批把缺 id 的补一次：
   *  /v1/catalog/{sf}/songs?ids=...&include=artists，失败就保留原名不补。 */
  // 目录接口的 include=artists 偶尔被网关吞掉，跨店面/资料库条目也常有
  // catalog id 查不到的情况。最后一道按歌手名反查一次 artist id：
  // 搜索结果里同名（繁简归一后）的第一条就是。按名字缓存，列表里同一个
  // 歌手只问一次。
  var artistIdByName = {};
  var artMissLogged = {};
  // 5.0.3：艺人名认不出来不再一条一行刷屏。同一轮里的未命中攒 1.5 秒合成一行汇报
  // （真机一个推荐页能连着 14 条，日志直接被它刷满）。
  var artMissQ = [];
  var artMissTimer = 0;
  function artMissNote(name, sf) {
    try {
      artMissLogged[name] = 1;
      if (artMissQ.length < 60) artMissQ.push(String(name));
      if (artMissTimer) return;
      artMissTimer = setTimeout(function () {
        artMissTimer = 0;
        var q = artMissQ; artMissQ = [];
        if (!q.length) return;
        var head = q.slice(0, 4).join('、');
        try { lgWarn('AM 艺人：' + q.length + ' 个名字在目录里没找到（当前 ' + sf + '）：' + head + (q.length > 4 ? ' 等' : '')); } catch (e) { }
      }, 1500);
    } catch (e) { }
  }
  // 拉丁店面（us/gb 这些）的目录里中国歌手用的是拉丁写法，拿汉字名去搜必然空手，
  // 白白多发一次请求还拖慢页面——直接判未命中。
  var CJK_SF = { cn: 1, hk: 1, tw: 1, mo: 1, sg: 1 };
  function hanNameOnLatinSf(name, sf) {
    if (!sf || CJK_SF[String(sf).toLowerCase()]) return false;
    return /[\u3400-\u9fff]/.test(String(name || ''));
  }
  // 1.6.1：名字→艺人 id 落盘 30 天。以前只在内存记，重启后一进歌单就要重新搜一遍，
  // 而这一步是有上限的（见 hydrateArtistIds），限流之下后面的歌手就永远补不上、
  // 点了没反应——「有些艺人不能跳转」的一大半来源在这里。
  var ARTNAME_KEY = 'am-artname:' + SESSION_SLOT;
  var ARTNAME_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var artNameLoaded = false;
  var artNameSavedAt = 0;
  function artNameLoadSaved() {
    if (artNameLoaded) return;
    artNameLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(ARTNAME_KEY, 'null'));
      if (saved && saved.m && Date.now() - (saved.at || 0) < ARTNAME_TTL_MS) {
        var ks = Object.keys(saved.m);
        for (var i = 0; i < ks.length; i++) if (saved.m[ks[i]]) artistIdByName[ks[i]] = saved.m[ks[i]];
      }
    } catch (e) { /* 存坏了当没有 */ }
  }
  function artNameSave() {
    try {
      if (Date.now() - artNameSavedAt < 5 * 1000) return;
      artNameSavedAt = Date.now();
      coda.storage.set(ARTNAME_KEY, JSON.stringify({ at: Date.now(), m: artistIdByName }));
    } catch (e) { }
  }

  var artCjkMissAt = {};
  /** 5.0.7：汉字名 → 国区/港区目录里的艺人 id。id 跨区一致，可直接在拉丁店面用。 */
  async function cjkArtistIdByName(name) {
    var key = String(name || '').trim();
    if (!key) return '';
    // 合唱名（「汪苏泷 & 五月天 阿信」这种）整串在目录里搜不到，拆出第一个歌手再认一次：
    // 真机日志里剩下的未命中全是这一类，拆开之后点歌手名就有落点了。
    var cands = [key];
    var sp = String(key).split(/\s*[&、,，/]\s*|\s+feat\.?\s+/i)[0];
    if (sp && sp !== key && sp.length > 1) cands.push(sp);
    var probe = async function (sf) {
      for (var c = 0; c < cands.length; c++) {
        var term = cands[c], want = relayToSimplified(term);
        try {
          var json = await api('/v1/catalog/' + sf + '/search', {
            quiet: true, timeout: 1800,
            query: { term: term, types: 'artists', limit: '5' },
          });
          var rows = (json.results && json.results.artists && json.results.artists.data) || [];
          for (var i = 0; i < rows.length; i++) {
            var nm = relayToSimplified((rows[i].attributes && rows[i].attributes.name) || '');
            if (nm && want && nm === want) return String(rows[i].id);
          }
        } catch (e) { }
      }
      return '';
    };
    try {
      var ids = await raceMs(Promise.all([probe(CN_SF), probe('hk')]), 1600, null);
      if (ids) {
        for (var k = 0; k < ids.length; k++) if (ids[k]) return ids[k];
      }
    } catch (e2) { }
    return '';
  }

  async function resolveArtistIdByName(name) {
    var key = String(name || '').trim();
    if (!key) return '';
    // 5.5.1：合名串不整串认。以前这里会拆出第一个歌手去认，于是「周杰伦, 言承旭 &
    // 五月天 阿信」被认成周杰伦的 id —— 行里明明写着五个人，点进去却是周杰伦一个人，
    // 还挡掉了后面的「拆成五个歌手」。合名的处理统一走 joinSplitGet / 补全里的拆名。
    if (splitArtistNames(key).length > 1) return '';
    artNameLoadSaved();
    if (artistIdByName[key]) return artistIdByName[key];
    // 5.5.1：认不出来的名字 10 分钟内不再重问（以前只有拉丁店面有这条负缓存，
    // 国区店面每打开一次列表就把同一批名字重问一遍：一份真机日志里同名 3~4 跳）
    if (artCjkMissAt[key] && Date.now() - artCjkMissAt[key] < 10 * 60 * 1000) return '';
    try {
      var sf = await storefront();
      if (hanNameOnLatinSf(key, sf)) {
        // 5.0.7 修：拉丁店面（us/gb/jp 这些）的目录里中国/日韩歌手是拉丁写法，拿汉字名去搜必然
        // 空手 —— 以前这里直接判未命中，真机上就成了「孙燕姿/林俊杰/邓紫棋/中岛美雪…点不动」
        // （一份 10 分钟日志里 13 条）。Apple 的艺人 id 是跨区一致的，所以先用国区/港区按
        // 汉字名认出 id（两路并发、先到先得、1.5 秒上限），这个 id 在当前店面照样能打开：
        // 实测 孙燕姿 83405200 → us「Yanzi Sun」、邓紫棋 425208570 → us「G.E.M.」。
        if (artCjkMissAt[key] && Date.now() - artCjkMissAt[key] < 10 * 60 * 1000) return '';
        var hitCjk = await cjkArtistIdByName(key);
        if (hitCjk) { artistIdByName[key] = hitCjk; artNameSave(); return hitCjk; }
        // 5.2.0：国区/港区都没认出来时，再拿汉字名直接问当前店面一次。有些名字在当前
        // 店面本身就按汉字收录（中文歌为主的外区账号很常见），漏掉这一路就一直是
        // 「点了没反应」，还要被下面 10 分钟的负缓存继续挡着。
        try {
          var jq = await api('/v1/catalog/' + sf + '/search', {
            quiet: true, timeout: 1800,
            query: { term: key, types: 'artists', limit: '5' },
          });
          var rq = (jq.results && jq.results.artists && jq.results.artists.data) || [];
          var wq = relayToSimplified(key);
          for (var iq = 0; iq < rq.length; iq++) {
            var nq = relayToSimplified((rq[iq].attributes && rq[iq].attributes.name) || '');
            if (nq && wq && (nq === wq || nq.indexOf(wq) === 0 || wq.indexOf(nq) === 0)) {
              var idq = String(rq[iq].id);
              artistIdByName[key] = idq;
              artNameSave();
              return idq;
            }
          }
        } catch (eq) { }
        artCjkMissAt[key] = Date.now();
        if (!artMissLogged[key]) artMissNote(key, sf);
        return '';
      }
      var json = await api('/v1/catalog/' + sf + '/search', {
        quiet: true,
        query: { term: key, types: 'artists', limit: '8' },
      });
      var rows = (json.results && json.results.artists && json.results.artists.data) || [];
      var want = relayToSimplified(key);
      var hit = '';
      var loose = '';
      for (var i = 0; i < rows.length; i++) {
        var nm = (rows[i].attributes && rows[i].attributes.name) || '';
        var nk = relayToSimplified(nm);
        if (nk === want) { hit = String(rows[i].id); break; }
        // 名字带后缀（feat. / 英文名并列 / 繁体变体）时按包含关系认一次
        if (!loose && nk && want && (nk.indexOf(want) === 0 || want.indexOf(nk) === 0)) loose = String(rows[i].id);
      }
      // 1.6.1：完全同名找不到就用包含匹配的第一条；再没有就认搜索结果第一条。
      // 以前这里直接判空并永久缓存，那些歌手在列表里就一直点不动。
      // 5.5.1：但「周杰伦, 言承旭 & 五月天 阿信」这种合名串不能走这条宽松匹配——
      // 整串被认成搜索结果第一条（也就是「周杰伦」），点开就跳到一个名字完全不同的
      // 艺人页，比跳不动更糟。合名串只认完全同名，剩下的交给拆名逻辑逐个认。
      var isJoinName = splitArtistNames(key).length > 1;
      if (!hit && rows.length && !isJoinName) {
        var firstNm = relayToSimplified((rows[0].attributes && rows[0].attributes.name) || '');
        var head = want.slice(0, 2);
        if (loose) hit = loose;
        else if (head && firstNm && firstNm.indexOf(head) >= 0) hit = String(rows[0].id);
      }
      // 5.1.9：当前店面整条没搜到（外区常见：这首歌只上架在别的区）——再去国区/港区按名字认一次。
      // Apple 的艺人 id 跨区一致，认出来照样能在当前店面打开。
      if (!hit && !rows.length) {
        var altId = await cjkArtistIdByName(key);
        if (altId) hit = altId;
      }
      if (hit) artistIdByName[key] = hit;
      // 3.4.2：查不到不再静默——「点了没反应」时日志里得能看出是名字没认出来
      else {
        artCjkMissAt[key] = Date.now();
        if (!artMissLogged[key]) artMissNote(key, sf);
      }
      artNameSave();
      return hit;
    } catch (e) {
      return '';
    }
  }

  // 1.6.6：目录曲目的歌手 id 是不变的事实，按歌曲 id 记 30 分钟，
  // 同一个歌单第二次打开（以及歌单之间交叉的曲目）就不用再发一次整批 songs 请求。
  var artMemo = {};
  var artMemoAt = 0;
  var ARMEMO_TTL_MS = 30 * 60 * 1000;
  // 5.5.1：整首歌在所有店面都查不到关系（跨区独占、下架、外区曲目）时记一笔，
  // 20 分钟内不再重复发批量请求——否则每次打开同一个歌单都要为这几首白等一次网络。
  var artNegCid = {};
  // 1.9.2：歌手 id 是不变的事实，落盘存 7 天。以前只在内存里记 30 分钟，
  // 每次重启后的第一个歌单都要为这一批 id 多等一次 /v1/catalog/*/songs（实测 1.1 秒）。
  var ARMEMO_PERSIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var ARMEMO_PERSIST_MAX = 1500;
  var artMemoLoaded = false;
  var artMemoSavedAt = 0;
  function artMemoPersistKey() { return 'am-art:' + SESSION_SLOT; }
  function artMemoLoadSaved() {
    if (artMemoLoaded) return;
    artMemoLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(artMemoPersistKey(), 'null'));
      if (saved && saved.m && Date.now() - (saved.at || 0) < ARMEMO_PERSIST_TTL_MS) {
        artMemo = saved.m;
        artMemoAt = Date.now();
      }
    } catch (e) { /* 存坏了就当没有 */ }
  }
  function artMemoSave(force) {
    try {
      if (!force && Date.now() - artMemoSavedAt < 10 * 1000) return;
      artMemoSavedAt = Date.now();
      var keys = Object.keys(artMemo);
      if (keys.length > ARMEMO_PERSIST_MAX) {
        var trimmed = {};
        for (var i = 0; i < keys.length && i < ARMEMO_PERSIST_MAX; i++) trimmed[keys[i]] = artMemo[keys[i]];
        artMemo = trimmed;
      }
      coda.storage.set(artMemoPersistKey(), JSON.stringify({ at: Date.now(), m: artMemo }));
    } catch (e) { /* 落不了盘不影响本次会话 */ }
  }
  // 5.2.8：曲目 id → 专辑 id 的记忆（落盘 90 天）。
  // 宿主播放页判断「封面能不能点」只看 track.album.id 是不是 0（NowPlayingView.tappableArtwork），
  // 而歌单/榜单/资料库的 tracks 关系里只有 albumName、没有 albums 关系，
  // song() 只能给 {name}，宿主拿到 AlbumRef.id = 0 —— 表现就是点封面不跳专辑页。
  // 这里按目录曲目 id 记下专辑 id（目录 id 跨区一致），补全一次就永久复用。
  var albumById = {};
  var ALBUM_PERSIST_TTL_MS = 90 * 24 * 60 * 60 * 1000;
  var ALBUM_PERSIST_MAX = 4000;
  var albumMemoLoaded = false;
  var albumMemoSavedAt = 0;
  function albumPersistKey() { return 'am-salbum:' + SESSION_SLOT; }
  function albumMemoLoadSaved() {
    if (albumMemoLoaded) return;
    albumMemoLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(albumPersistKey(), 'null'));
      if (saved && saved.m && Date.now() - (saved.at || 0) < ALBUM_PERSIST_TTL_MS) albumById = saved.m;
    } catch (e) { /* 存坏了当没有 */ }
  }
  function albumMemoSave(force) {
    try {
      if (!force && Date.now() - albumMemoSavedAt < 10 * 1000) return;
      albumMemoSavedAt = Date.now();
      var keys = Object.keys(albumById);
      if (keys.length > ALBUM_PERSIST_MAX) {
        var trimmed = {};
        for (var i = keys.length - ALBUM_PERSIST_MAX; i < keys.length; i++) trimmed[keys[i]] = albumById[keys[i]];
        albumById = trimmed;
      }
      coda.storage.set(albumPersistKey(), JSON.stringify({ at: Date.now(), m: albumById }));
    } catch (e) { /* 落不了盘不影响本次会话 */ }
  }
  function albumHasId(s) {
    // 5.5.1：只认真 id（目录纯数字 / 资料库 l.xxx）。名字兜底 id（am-al:…）不算 ——
    // 它只是让宿主把封面渲染成可点，补全逻辑还得继续找真 id 把它换掉。
    var id = s && s.album && typeof s.album === 'object' ? String(s.album.id || '') : '';
    return /^\d+$/.test(id) || /^l\./.test(id);
  }
  /** 把专辑 id 写进这首歌：宿主只认 album.id（字符串/数字）；名字缺了就补上 */
  function albumFillSong(s, id, name) {
    if (!s || !id) return false;
    if (albumHasId(s) && String(s.album.id) === String(id)) return false;
    var alb = s.album && typeof s.album === 'object' ? s.album : { id: '', name: String(s.album || '') };
    alb.id = String(id);
    if (!alb.name && name) alb.name = String(name);
    s.album = alb;
    return true;
  }

  /** 5.5.0：任何一发请求只要顺手带回了 albums 关系，就记进「曲目 id → 专辑 id/名」记忆，
   *  并记下这张专辑在哪个区服取到过。5.4.2 之前只有「补艺人 id」那一发记，其余几发虽然
   *  也带 include（艺人页曲目、isrc 认 id、名字锁、搜索补 id）却把专辑关系丢在地上，
   *  宿主那边就是一批「有艺人 id、没有专辑 id」的曲目——点封面/专辑名毫无反应。 */
  function albMemoSeed(cat, item, sf) {
    cat = String(cat || '');
    if (!cat) return;
    var rel = item && item.relationships && item.relationships.albums && item.relationships.albums.data;
    if (!rel || !rel.length) return;
    var id = String(rel[0].id || '');
    if (!/^\d+$/.test(id)) return;
    var name = (rel[0].attributes && rel[0].attributes.name) || '';
    var cur = albumById[cat];
    if (cur && cur.id === id && (cur.name || !name)) return;
    albumById[cat] = { id: id, name: name || (cur && cur.name) || '' };
    try { albumMemoSave(); } catch (e) { /* 落不了盘不影响本次 */ }
    try { albIdxSet(name || (cur && cur.name), item && item.attributes && item.attributes.artistName, id); } catch (eN) { }
    if (sf) { try { albSfSet(id, sf); } catch (e2) { } }
  }

  /** 4.9.5：别的请求顺手带回来的艺人关系直接记进记忆。
   *  曲目索要名字那一发（libNameResolve，include=artists）和「补艺人 id」那一发
   *  问的是同一批 id：先记下，后面这批发不出去就省了。 */
  function artMemoSeed(cat, list) {
    cat = String(cat || '');
    if (!cat || !list || !list.length) return;
    if (!artMemoAt || Date.now() - artMemoAt > ARMEMO_TTL_MS) { artMemo = {}; artMemoAt = Date.now(); }
    var cur = artMemo[cat];
    if (cur && cur.length && cur[0] && cur[0].id) return;
    artMemo[cat] = list;
    try { artMemoSave(); } catch (e) { /* 落不了盘不影响 */ }
  }
  /** 2.4.22：已有中文艺人名就别被外区英文名盖掉（id 照收，点歌手名照样能跳） */
  function artKeepHan(prev, next) {
    var list = next || [];
    var oldName = (prev && prev[0] && prev[0].name) || '';
    if (oldName && zhHasHan(oldName) && (!list[0] || !zhHasHan(list[0].name || ''))) {
      var out = list.slice();
      out[0] = { id: (list[0] && list[0].id) || (prev[0] && prev[0].id) || '', name: oldName };
      return out;
    }
    return list;
  }
  /** 3.4.2：目录 id 那一拨单独成函数——以前「没有目录 id 的曲目」会在这里直接 return，
   *  连按名字补 id 的机会都没有，那些歌手就永远点不动。 */
  async function artistIdsByCid(need, list) {
    // 先看记忆里有没有（内存 30 分钟；重启后先用落盘那份 7 天的）
    artMemoLoadSaved();
    albumMemoLoadSaved();
    var nowMemo = Date.now();
    if (!artMemoAt || nowMemo - artMemoAt > ARMEMO_TTL_MS) { artMemo = {}; artMemoAt = nowMemo; }
    var rest = [];
    for (var n0 = 0; n0 < need.length; n0++) {
      var cid0 = need[n0].cid;
      // 5.5.1：这首歌在哪个店面都查不到关系（跨区独占/下架/外区曲目），20 分钟内不再重复问；
      // 行里已经有名字兜底 id，宿主照常可点，不补也不会变成死文字。
      if (artNegCid[cid0] && nowMemo - artNegCid[cid0] < 20 * 60 * 1000) continue;
      var known = artMemo[cid0];
      var okA = false;
      if (known && known.length && catalogArtistId(known[0] && known[0].id)) { need[n0].song.artists = artKeepHan(need[n0].song.artists, known); okA = true; }
      // 5.2.8：专辑 id 也一并看记忆；两边都齐的行不用再发请求
      var alb0 = albumById[cid0];
      if (alb0 && alb0.id) albumFillSong(need[n0].song, alb0.id, alb0.name);
      if (okA && albumHasId(need[n0].song)) continue;
      rest.push(need[n0]);
    }
    need = rest;
    if (!need.length) return true;
    var sf = await storefront();
    var byCid = {};
    // 5.2.8：同一发请求里把 albums 关系也带回来——歌 → 专辑 id 是播放页封面
    // 能不能点开专辑页的唯一依据，之前这一发只要 artists，专辑 id 永远补不上。
    var albSeen = {};
    // 5.1.9：一批 id 在当前店面查不到，多半是这首来自别的店面（外区歌单/跨区收藏）。
    // Apple 的曲目 id 是跨区一致的，换个店面再问一次就能拿到 artists 关系——
    // 以前只问当前店面，外区很多歌的艺人名于是永远没有 id，点了不跳。
    var askSongs = async function (storeSf, ids) {
      try {
        var json = await api('/v1/catalog/' + storeSf + '/songs', {
          quiet: true,
          query: { ids: ids.join(','), include: 'artists,albums' },
        });
        dataList(json).forEach(function (row) {
          var rid = String(row.id);
          var rel = row.relationships && row.relationships.artists && row.relationships.artists.data;
          if (rel && rel.length) {
            byCid[rid] = rel.map(function (a) {
              return { id: String(a.id), name: (a.attributes && a.attributes.name) || '' };
            });
            artMemo[rid] = byCid[rid];
          }
          var albRel = row.relationships && row.relationships.albums && row.relationships.albums.data;
          if (albRel && albRel.length && albRel[0].id) {
            albumById[rid] = { id: String(albRel[0].id), name: (albRel[0].attributes && albRel[0].attributes.name) || '' };
            albSeen[rid] = 1;
          }
        });
      } catch (e) { /* 补不上不影响播放与歌词 */ }
    };
    for (var start = 0; start < need.length; start += 100) {
      var slice = need.slice(start, start + 100);
      var seenIds = {};
      var ids = [];
      for (var j = 0; j < slice.length; j++) {
        if (!seenIds[slice[j].cid]) { seenIds[slice[j].cid] = 1; ids.push(slice[j].cid); }
      }
      if (!ids.length) continue;
      await askSongs(sf, ids);
      var miss = ids.filter(function (x) { return !byCid[x] && !albSeen[x]; });
      // 最多再问两个店面（国区 → 美区），没命中的那批才补，别把整批重发一遍
      var ALT_SF = sf === CN_SF ? ['us'] : [CN_SF, 'us'];
      for (var alt = 0; alt < ALT_SF.length && miss.length; alt++) {
        var before = miss.length;
        await askSongs(ALT_SF[alt], miss);
        miss = miss.filter(function (x) { return !byCid[x] && !albSeen[x]; });
        if (miss.length === before) continue;
      }
    }
    artMemoSave();
    try { albumMemoSave(); } catch (eAlbSave) { }
    for (var k = 0; k < need.length; k++) {
      var fixed = byCid[need[k].cid];
      if (fixed && fixed.length && fixed[0].id) need[k].song.artists = artKeepHan(need[k].song.artists, fixed);
      var albF = albumById[need[k].cid];
      if (albF && albF.id) albumFillSong(need[k].song, albF.id, albF.name);
      // 5.5.1：两个店面都没给出任何关系 → 记负缓存，20 分钟内别再问
      if (!fixed && !(albF && albF.id)) {
        try {
          var negKeys = Object.keys(artNegCid);
          if (negKeys.length > 2000) artNegCid = {};
          artNegCid[need[k].cid] = Date.now();
        } catch (eNeg) { /* 记不上不影响正确性 */ }
      }
    }
    return true;
  }

  // 5.0.3：艺人补全的软预算。补全是「锦上添花」，不能让它把整页卡住。
  // 5.1.8：420ms 在蜂窝网/冷缓存下几乎等于「不等」，一批 100 个 id 的 include=artists 常常刚发出
  // 就被丢弃，于是歌曲行的艺人名全成了死文字（点了不跳）。这里放到 1500ms —— 这是上限不是固定等待，
  // 网快时真实耗时仍是一次请求的时间。
  var HYDRATE_BUDGET_MS = 2500;
  // 5.2.8：列表页（榜单/歌单/首页歌架）等专辑 id 的上限。专辑 id 决定播放页封面能不能点开
  // 专辑页，命中记忆是 0ms；没命中就等一发批量请求，最多 900ms，超时的部分继续在后台补、下次秒开。
  var ALBUM_AWAIT_MS = 900;

  async function hydrateArtistIds(songs) {
    var list = songs || [];
    var need = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s) continue;
      var hasId = s.artists && s.artists.length && s.artists[0] && catalogArtistId(s.artists[0].id);
      // 5.2.8：专辑 id 和艺人 id 一起补——只缺专辑 id 的行同样要进这一批，
      // 否则歌单/榜单里点开播放页时封面永远不可点（跳不了专辑页）。
      if (hasId && albumHasId(s)) continue;
      var cid = (s.data && s.data.catalogId) || '';
      if (!cid) {
        var raw = String(s.id || '');
        if (/^\d+$/.test(raw)) cid = raw;
      }
      if (cid) need.push({ song: s, cid: cid });
    }
    // 5.0.3：整段补全给一个软预算（620ms）。超时先把页面交出去，补全自己在后台跑完，
    // 结果落进 30 天名字缓存 / artMemo，下次打开就是命中。以前这里是「无限等网络」，
    // 真机上打开一个 49 首的外区歌单，光补艺人 id 就可能在蜂窝网上再拖 3~5 秒。
    var fill = (async function () {
      if (need.length) {
        try { await artistIdsByCid(need, list); } catch (eCid) { /* 补不上不影响下面按名字补 */ }
      }
      // 5.2.0：这一层以前只看 artists[0]、只认前 32 个名字，而且认到之后把整
      // artists 数组替换成单条——合唱曲的第二位歌手于是永远没有 id（点了不跳），
      // 44 首以上的列表后半截也全漏。现在逐个歌手补齐、原地写 id、上限放到 240：
      // 只补缺的那几条，已经带 id 的原样不动，合唱结构保持不变。
      // 5.5.1：合名歌手（合唱曲只给了一串名字）——整串认不出来，就先拆开逐个认：
      // 拆开后能认回两个及以上真歌手，才把这一行换成拆开后的歌手（各带真 id）；
      // 只认出一个就不拆，保留整串（整串有名字兜底 id，照样可点，打开时按名字现查）。
      // 这样「伍佰 & China Blue」「Earth, Wind & Fire」这类正常名字不会被拆坏：
      // 拆开认不出来，一个都不采用。
      var didSplit = false;
      try {
        var joinRows = [];
        for (var jr = 0; jr < list.length && joinRows.length < 12; jr++) {
          var sj = list[jr];
          if (!sj || !sj.artists || sj.artists.length !== 1) continue;
          var aj0 = sj.artists[0];
          if (!aj0 || !aj0.name || catalogArtistId(aj0.id)) continue;
          var partsJ = splitArtistNames(aj0.name);
          if (partsJ.length > 1) joinRows.push({ song: sj, parts: partsJ, full: aj0.name });
        }
        for (var jb = 0; jb < joinRows.length; jb += 4) {
          var sliceJ = joinRows.slice(jb, jb + 4);
          await Promise.all(sliceJ.map(async function (rowJ) {
            try {
              var idsJ = await Promise.all(rowJ.parts.map(function (pJ) {
                return resolveArtistIdByName(pJ).catch(function () { return ''; });
              }));
              var gotJ = 0;
              for (var zJ = 0; zJ < idsJ.length; zJ++) if (idsJ[zJ]) gotJ++;
              if (gotJ < 2) return;
              rowJ.song.artists = rowJ.parts.map(function (pJ, ixJ) {
                return { id: idsJ[ixJ] || synthArtistId(pJ), name: pJ };
              });
              // 记下来：之后再构造任何列表都是同步拆好的（播放队列快照也能拿到五个歌手）
              joinSplitRemember(rowJ.full, rowJ.parts);
              // 刚认过一轮：没认出来的先记 10 分钟静默，别让后面的补全再为同一批名字
              // 各发一次搜索（真机上一个 50 首歌单能省十几跳）
              for (var zM = 0; zM < idsJ.length; zM++) {
                if (!idsJ[zM] && !artCjkMissAt[rowJ.parts[zM]]) artCjkMissAt[rowJ.parts[zM]] = Date.now();
              }
              didSplit = true;
            } catch (eRowJ) { /* 单行拆不动就保持整串 */ }
          }));
        }
      } catch (eJoin) { /* 拆名是锦上添花，失败不影响整页 */ }
      if (didSplit) { try { if (pluginHandle && pluginHandle.changed) pluginHandle.changed(); } catch (eChJ) { } }
      var names = [];
      for (var m = 0; m < list.length; m++) {
        var s2 = list[m];
        if (!s2 || !s2.artists || !s2.artists.length) continue;
        for (var q2 = 0; q2 < s2.artists.length; q2++) {
          var a2 = s2.artists[q2];
          if (!a2 || !a2.name || catalogArtistId(a2.id)) continue;
          if (names.indexOf(a2.name) < 0) names.push(a2.name);
          if (names.length >= 240) break;
        }
        if (names.length >= 240) break;
      }
      for (var n = 0; n < names.length; n += 8) {
        var group = names.slice(n, n + 8);
        var found = await Promise.all(group.map(function (nm) { return resolveArtistIdByName(nm); }));
        for (var g = 0; g < group.length; g++) {
          var aid = found[g];
          if (!aid) continue;
          for (var p2 = 0; p2 < list.length; p2++) {
            var s3 = list[p2];
            if (!s3 || !s3.artists || !s3.artists.length) continue;
            for (var z3 = 0; z3 < s3.artists.length; z3++) {
              var a3 = s3.artists[z3];
              if (a3 && a3.name === group[g] && !catalogArtistId(a3.id)) a3.id = aid;
            }
          }
        }
      }
    })();
    await raceMs(fill, HYDRATE_BUDGET_MS, null);
    // 5.2.1：这一批还有多少行没拿到艺人 id，一次一行报出来（真机日志能直接看出
    // 「点了不跳」的名单），别一条一行刷屏。
    // 5.5.1：名字兜底 id 上线后，只有「连名字都没有」才算真的补不到；
    // 只有名字的那些行已经可点（打开时按名字现查），单独报一行看看占比就行。
    try {
      var missRows = 0, fallbackRows = 0, missNames = [];
      for (var qm = 0; qm < list.length; qm++) {
        var sm = list[qm];
        if (!sm || !sm.artists || !sm.artists.length) continue;
        var bad = false, fbRow = false;
        for (var qa = 0; qa < sm.artists.length; qa++) {
          var aa = sm.artists[qa];
          if (!aa || !aa.name) continue;
          if (!aa.id) bad = true;
          else if (String(aa.id).indexOf(SYNTH_ARTIST) === 0) fbRow = true;
          else continue;
          if (missNames.length < 6 && missNames.indexOf(aa.name) < 0) missNames.push(aa.name);
        }
        if (bad) missRows++;
        if (fbRow) fallbackRows++;
      }
      if (missRows) lgWarn('AM 艺人：' + missRows + '/' + list.length + ' 首没补到歌手 id（点歌手名不会跳）：' + missNames.join('、'));
      else if (fallbackRows) lgWarn('AM 艺人：' + fallbackRows + '/' + list.length + ' 首用名字兜底 id（照样可点，打开时按名字现查）：' + missNames.slice(0, 4).join('、'));
    } catch (eLM) { }
    // 3.4.2 / 5.0.3：不管有没有超时，剩下的名字都在后台慢慢认——认到就落进 30 天缓存，
    // 再让宿主重取一次列表。表现上是「刚点没反应，过几秒再点能跳了」，不再让整页干等。
    fill.then(function () {
      var left = [];
      for (var q0 = 0; q0 < list.length; q0++) {
        var s4 = list[q0];
        if (!s4 || !s4.artists || !s4.artists.length) continue;
        if (s4.artists[0] && catalogArtistId(s4.artists[0].id)) continue;
        var nm4 = s4.artists[0] && s4.artists[0].name;
        if (nm4 && left.indexOf(nm4) < 0) left.push(nm4);
      }
      if (left.length) { try { artistBackfill(left); } catch (eBf) { } }
    }, function () { });
    return list;
  }

  /* 3.4.2：后台把剩下的歌手名认成目录 id。一次最多 60 个、每批 6 个、批间 250ms，
   *  两分钟内只跑一轮，别跟探索页抢带宽；认到一个就让宿主重取列表，把 id 填上去。 */
  var artBackfillAt = 0;
  var artBackfillBusy = false;
  function artistBackfill(names) {
    if (!names || !names.length) return;
    var now = Date.now();
    if (artBackfillBusy || now - artBackfillAt < 120 * 1000) return;
    artBackfillAt = now;
    artBackfillBusy = true;
    var queue = names.slice(0, 60);
    (async function () {
      var got = 0;
      for (var i = 0; i < queue.length; i += 6) {
        var group = queue.slice(i, i + 6);
        var res = await Promise.all(group.map(function (nm) {
          return resolveArtistIdByName(nm).catch(function () { return ''; });
        }));
        for (var g = 0; g < res.length; g++) if (res[g]) got++;
        if (i + 6 < queue.length && typeof setTimeout === 'function') {
          await new Promise(function (r) { setTimeout(r, 250); });
        }
      }
      artBackfillBusy = false;
      if (got && pluginHandle && pluginHandle.changed) {
        try { lgWarn('AM 艺人：后台补上 ' + got + ' 个歌手 id'); } catch (eLg) { }
        try { pluginHandle.changed(); } catch (eCh) { }
      }
    })();
  }

  function relAlbum(item) {
    var rel = item.relationships && item.relationships.albums && item.relationships.albums.data;
    if (rel && rel.length) {
      return { id: String(rel[0].id), name: (rel[0].attributes && rel[0].attributes.name) || '' };
    }
    var name = item.attributes && item.attributes.albumName;
    return name ? { name: name } : undefined;
  }

  /* ===== 5.5.1：名字兜底 id 的解码端 =====================================
   * 名字 id（am-an:名字 / am-al:专辑名+艺人名）不是一个真目录 id，插件在打开
   * 艺人页/专辑页时按名字现查目录：查到就换成真 id 走正常流程，查不到就按名字
   * 搜一批歌拼一页，保证「点了有东西看、有歌能播」，绝不空页。 */
  function nameQuery(name, extra) {
    var nm = String(name || '').trim();
    var ex = String(extra || '').trim();
    if (!nm) return '';
    return ex ? nm + ' ' + ex : nm;
  }

  /** 目录里按名字认艺人：当前店面先认，认不到再问国区（艺人 id 跨区一致） */
  async function findCatalogArtistByName(name) {
    var nm = String(name || '').trim();
    if (!nm) return null;
    var want = relayToSimplified(nm);
    var sfs = [];
    try { sfs.push(await storefront()); } catch (e) { }
    if (CN_SF && sfs.indexOf(CN_SF) < 0) sfs.push(CN_SF);
    for (var i = 0; i < sfs.length; i++) {
      try {
        var j = await api('/v1/catalog/' + sfs[i] + '/search', {
          quiet: true, timeout: 2000,
          query: { term: nm, types: 'artists', limit: '8' },
        });
        var rows = (j.results && j.results.artists && j.results.artists.data) || [];
        for (var r = 0; r < rows.length; r++) {
          var rn = relayToSimplified((rows[r].attributes && rows[r].attributes.name) || '');
          if (rn && want && rn === want) return rows[r];
        }
      } catch (e2) { /* 换个店面继续 */ }
    }
    return null;
  }

  /** 目录里按「专辑名 + 艺人名」认专辑 id */
  async function resolveAlbumIdByName(name, artistName) {
    var nm = String(name || '').trim();
    if (!nm) return '';
    try {
      var hit = albIdxGet(nm, artistName);
      if (hit && /^\d+$/.test(String(hit.id || ''))) return String(hit.id);
    } catch (eIdx) { /* 倒排表没命中就现查 */ }
    var sfs = [];
    try { sfs.push(await storefront()); } catch (e) { }
    if (CN_SF && sfs.indexOf(CN_SF) < 0) sfs.push(CN_SF);
    var want = relayToSimplified(nm);
    // 5.5.1：先拿完整名字搜，搜不到再拿去掉「 - Single/- EP」这种 Apple 自加后缀的名字搜
    var terms = [nameQuery(nm, artistName)];
    var core = albumNameCore(nm);
    if (core) terms.push(nameQuery(core, artistName));
    for (var i = 0; i < sfs.length; i++) {
      for (var t = 0; t < terms.length; t++) {
        try {
          var j = await api('/v1/catalog/' + sfs[i] + '/search', {
            quiet: true, timeout: 2200,
            query: { term: terms[t], types: 'albums', limit: '10' },
          });
          var rows = (j.results && j.results.albums && j.results.albums.data) || [];
          for (var r = 0; r < rows.length; r++) {
            var rn = relayToSimplified((rows[r].attributes && rows[r].attributes.name) || '');
            if (!rn || !want) continue;
            // 后缀有无都算同一张：完整名互相包含即视为命中
            if (rn === want || rn.indexOf(want) === 0 || want.indexOf(rn) === 0) {
              var got = String(rows[r].id);
              try { albIdxSet(nm, artistName, got); albMemoSave(); albSfSet(got, sfs[i]); } catch (eSet) { }
              return got;
            }
          }
        } catch (e2) { /* 换个词/换个店面继续 */ }
      }
    }
    return '';
  }

  /** 艺人页兜底：目录里确实没有这个艺人时，按名字搜歌拼一页 */
  async function artistFallbackPage(name) {
    var nm = String(name || '').trim();
    if (!nm) return null;
    var rows = [];
    try {
      var sf = await storefront();
      var j = await api('/v1/catalog/' + sf + '/search', {
        quiet: true, timeout: 2500,
        query: { term: nm, types: 'songs', limit: '30' },
      });
      rows = (j.results && j.results.songs && j.results.songs.data) || [];
    } catch (e) { rows = []; }
    var want = relayToSimplified(nm);
    var mine = rows.filter(function (r) {
      var an = String((r.attributes && r.attributes.artistName) || '');
      return an && want && relayToSimplified(an).indexOf(want) >= 0;
    });
    var list = (mine.length ? mine : rows).map(song);
    if (!list.length) return null;
    try { await hydrateArtistIds(list); } catch (eH) { /* 补不上也照样出一页 */ }
    try {
      lgWarn('AM 艺人页：' + nm + ' 目录里没有这个艺人 → 按名字拼了 ' + list.length + ' 首');
    } catch (eL) { }
    return {
      artist: { id: synthArtistId(nm), name: nm, songCount: list.length, data: { kind: 'artists' } },
      songs: list,
    };
  }

  /** 专辑页兜底：目录里确实没有这张专辑时，按「专辑名 + 艺人名」搜歌拼一页 */
  async function albumFallbackPage(name, artistName, idStr) {
    var nm = String(name || '').trim();
    if (!nm) return null;
    var want = relayToSimplified(nm);
    var terms = [nameQuery(nm, artistName)];
    var core = albumNameCore(nm);
    if (core) terms.push(nameQuery(core, artistName));
    var rows = [];
    for (var t = 0; t < terms.length && !rows.length; t++) {
      try {
        var sf = await storefront();
        var j = await api('/v1/catalog/' + sf + '/search', {
          quiet: true, timeout: 2500,
          query: { term: terms[t], types: 'songs', limit: '50' },
        });
        rows = (j.results && j.results.songs && j.results.songs.data) || [];
      } catch (e) { rows = []; }
    }
    var mine = rows.filter(function (r) {
      var an = relayToSimplified((r.attributes && r.attributes.albumName) || '');
      return an && want && (an === want || an.indexOf(want) === 0 || want.indexOf(an) === 0);
    });
    if (!mine.length) return null;
    var songsOut = mine.map(song);
    for (var i = 0; i < songsOut.length; i++) albumFillSong(songsOut[i], idStr, nm);
    try { await hydrateArtistIds(songsOut); } catch (eH) { /* 补不上不影响这一页 */ }
    try {
      lgWarn('AM 专辑页：' + nm + ' 目录里没有这张 → 按名字拼了 ' + songsOut.length + ' 首');
    } catch (eL) { }
    return {
      album: {
        id: idStr,
        title: nm,
        artists: artistName ? nameFallbackArtists([{ id: '', name: String(artistName) }]) : [],
        trackCount: songsOut.length,
        data: { kind: 'albums' },
      },
      songs: songsOut,
    };
  }

  // 资料库对象的 type 是 library-songs / library-albums，宿主的 kind 只认基础四类
  var KIND_MAP = {    'library-songs': 'songs',
    'library-albums': 'albums',
    'library-playlists': 'playlists',
    'library-artists': 'artists',
  };

  function kindOf(item) {
    var t = String((item && item.type) || '');
    return KIND_MAP[t] || t;
  }

  // Apple 对一部分曲目发的是占位 ISRC（HKH000000000 这种），跨源按 ISRC 匹配时
  // 是纯噪声：既撞不上别家，也占掉标题匹配的机会。末尾 8 个 0 一律当没给。
  function realIsrc(value) {
    var v = value ? String(value).trim().toUpperCase() : '';
    if (!v) return undefined;
    if (/^[A-Z]{2}[A-Z0-9]{10}$/.test(v) === false) return undefined;
    if (/0{8,}$/.test(v)) return undefined;
    return v;
  }

  // ===== 跨区目录 id 对照表（1.7.0）==========================================
  // 同一条录音在每个区服是各自的目录 id：港区收藏的是 2002，在国区是 3003。
  // 宿主的星星只拿「当前区服那套 id」去 likedTrackIDs 里查，id 换了星就灭；
  // 本地收藏按 id 记账，换区之后同一首歌也会多出一份。所以必须记 isrc ↔ 各区 id：
  // 每条扫到的目录曲目都顺手写一行（id 由我们自己的请求回来，可信）。
  var ISRC_CAT_KEY = 'am-isrc-cat';
  var ISRC_CAT_CAP = 4000;
  var isrcCatMemo = null;
  var isrcCatDirty = false;
  function isrcCatMap() {
    if (isrcCatMemo) return isrcCatMemo;
    try { isrcCatMemo = JSON.parse(coda.storage.get(ISRC_CAT_KEY, '{}')) || {}; } catch (e) { isrcCatMemo = {}; }
    return isrcCatMemo;
  }
  function isrcCatSave() {
    if (!isrcCatDirty) return;
    try {
      var m = isrcCatMap();
      var ks = Object.keys(m);
      if (ks.length > ISRC_CAT_CAP) {
        ks.sort(function (a, b) { return ((m[a] && m[a].at) || 0) - ((m[b] && m[b].at) || 0); });
        var drop = ks.length - ISRC_CAT_CAP;
        for (var i = 0; i < drop; i++) delete m[ks[i]];
      }
      coda.storage.set(ISRC_CAT_KEY, JSON.stringify(m));
      isrcCatDirty = false;
    } catch (e) { }
  }
  // 落盘 30 秒一批：收藏一次最多写两三条，不必每条都序列化一遍
  var isrcCatSaveAt = 0;
  var isrcCatTimer = null;
  function isrcCatTouch() {
    isrcCatDirty = true;
    if (Date.now() - isrcCatSaveAt >= 30000) {
      isrcCatSaveAt = Date.now();
      isrcCatSave();
      return;
    }
    // 2.4.23：这 30 秒里学的条目原来只留在内存，退出/切后台没机会再触发一次就丢了。
    // 补一个 6 秒后的尾写，把这一批落下去（仍受 30 秒节流约束，不会变成每条一写）。
    if (isrcCatTimer) return;
    try {
      isrcCatTimer = setTimeout(function () {
        isrcCatTimer = null;
        if (!isrcCatDirty) return;
        isrcCatSaveAt = Date.now();
        isrcCatSave();
      }, 6000);
      if (isrcCatTimer && isrcCatTimer.unref) isrcCatTimer.unref();
    } catch (e) { }
  }
  /** 当前区服（同步值）：换区开关优先，其次宿主返回过的账号地区 */
  function sfNowSync() {
    try {
      if (REGION_OVERRIDE) return String(REGION_OVERRIDE);
      if (FORCE_STOREFRONT) return String(FORCE_STOREFRONT);
      if (storefrontCache) return String(storefrontCache);
    } catch (e) { }
    return '';
  }
  function isrcCatLearn(isrc, sf, cat) {
    isrc = String(isrc || '').toUpperCase();
    sf = String(sf || '');
    cat = String(cat || '');
    if (!/^[A-Z]{2}[A-Z0-9]{10}$/.test(isrc)) return;
    if (!/^[a-z]{2}$/.test(sf) || !/^\d+$/.test(cat)) return;
    var m = isrcCatMap();
    var e = m[isrc] || (m[isrc] = { at: 0 });
    if (e[sf] === cat) return;
    e[sf] = cat; e.at = Date.now();
    isrcCatTouch();
  }
  /** 1.7.0：手上有一批 isrc 但当前区服还没认过它们（第一次进这个区）。
   *  一次目录查询就能补齐（filter[isrc] 支持逗号并列），补完永久落盘；
   *  不补的话「别区收藏的那首在本区」永远对不上 id，星就是灰的。 */
  async function isrcCatResolveBatch(list, sf) {
    sf = String(sf || '');
    if (!sf) return 0;
    // 5.0.4：filter[isrc] 上限 25（第 26 个起 400），以前这里攒 40 个，超了整批作废
    var miss = [], seen = {};
    for (var i = 0; i < (list || []).length && miss.length < 25; i++) {
      var v = realIsrc(list[i]);
      if (!v || seen[v] || isrcCatFor(v, sf)) continue;
      seen[v] = 1;
      miss.push(v);
    }
    if (!miss.length) return 0;
    var got = 0;
    try {
      var j = await api('/v1/catalog/' + sf + '/songs', {
        quiet: true,
        timeout: 3500,
        // 4.9.5：认 id 的这一发顺手把艺人关系带回来（不额外计价）。
        // 进专辑时「补中文名」和「补艺人 id」问的是同一批 id，以前各发一次，
        // 真机两次各 1.2~1.3 秒；现在后一发能直接在记忆里命中。
        // 5.5.0：连 albums 一起要回来——这批 id 之后就是详情页的曲目，缺专辑 id
        // 宿主那行「点专辑名/封面进专辑页」就是死文字。
        query: { 'filter[isrc]': miss.join(','), limit: '50', include: 'artists,albums' },
      });
      var rows = dataList(j);
      for (var r = 0; r < rows.length; r++) {
        var at = rows[r].attributes || {};
        var is = realIsrc(at.isrc);
        var cat = String(rows[r].id || '');
        if (is && /^\d+$/.test(cat) && miss.indexOf(is) >= 0) {
          isrcCatLearn(is, sf, cat);
          try { zhLearn(is, cat, at.name, at.artistName); } catch (eZ) { }
          var relAr = rows[r].relationships && rows[r].relationships.artists && rows[r].relationships.artists.data;
          if (relAr && relAr.length) {
            try {
              artMemoSeed(cat, relAr.map(function (ax) {
                return { id: String(ax.id), name: (ax.attributes && ax.attributes.name) || '' };
              }));
            } catch (eRa) { }
          }
          // 5.5.0：专辑关系也记进记忆（并记住它属于哪个区服），后面外区点进来就不用盲试
          try { albMemoSeed(cat, rows[r], sf); } catch (eAb) { }
          got++;
        }
      }
    } catch (e) { }
    if (got) { try { isrcCatSave(); } catch (e) { } }
    return got;
  }
  /** 2.2.3：换区后把整份收藏的 isrc 在本区目录认一遍。一批 40 个，最多 4 轮，
   *  某轮 0 命中就收手（说明本区确实没有这些歌），返回新认回的条数。
   *  换区后星能不能点亮全看这张表，以前只有进「喜爱歌曲」时补 20 个，
   *  别区收藏多的时候要反复进页面才补齐。 */
  async function isrcResolveSweep(list, sf, rounds) {
    if (!sf || !list || !list.length) return 0;
    var got = 0;
    for (var r = 0; r < (rounds || 4); r++) {
      var g = await isrcCatResolveBatch(list, sf).catch(function () { return 0; });
      if (!g) break;
      got += g;
    }
    return got;
  }

  function isrcCatFor(isrc, sf) {
    isrc = String(isrc || '').toUpperCase();
    sf = String(sf || '');
    if (!isrc || !sf) return '';
    var e = isrcCatMap()[isrc];
    var v = e && e[sf];
    return (v && /^\d+$/.test(String(v))) ? String(v) : '';
  }
  /** 5.0.4：反着查——「这个区服的这个目录 id 对应哪条 isrc」。
   *  宿主的播放条目不一定带 isrc（真机日志里《Yes! Tokyo》就是只有 id），
   *  而跨区换名只有 isrc 走得通（外区独有曲目的 id 换区全 404）。 */
  var isrcRev = null, isrcRevAt = 0;
  function isrcByCatId(sf, id) {
    sf = String(sf || '');
    id = String(id || '');
    if (!sf || !/^\d+$/.test(id)) return '';
    if (!isrcRev || Date.now() - isrcRevAt > 10 * 60 * 1000) {
      var m = isrcCatMap();
      isrcRev = {};
      for (var k in m) {
        var e = m[k];
        if (!e || !e[sf]) continue;
        isrcRev[String(e[sf])] = k;
      }
      isrcRevAt = Date.now();
    }
    return isrcRev[id] || '';
  }

  // ---- 2.4.11/2.4.12：外区把曲名/艺名显示成国区/港区的写法 -----------------
  // 宿主放一首 AM 歌时，会把歌名和艺名拿去找网易/QQ/酷狗/酷我/咪咕/汽水那一圈
  // （内置平台插件 + 「自定义源管理」里的第三方脚本）。美区的曲名是本地化的英文：
  // 《The Day It Rained》《Who Cares》，拿去按英文搜，二十几个音源一起回
  // 「没有找到同一首歌」；国区叫《那天下雨了》《谁稀罕》就搜得到。
  // 所以外区的歌曲对象改用国区/港区目录里的名字：播放条显示中文，宿主拿去跨源
  // 匹配的也是中文。只换显示名，id / isrc / 收藏写回全不动。
  //
  // 2.4.12：名字不再在列表页批量去问 Apple。2.4.11 一进美区音乐库就按 ids 连发
  // 几十个目录请求，直接把 Apple 的限流撞出来了（日志里「AM 限流 429」之后搜索和
  // 歌词一起失灵，比原来更糟）。改成**播放时顺手学**：取跨区标题那一步本来就已经
  // 拿到「这条录音在国区/港区叫什么」，把它存下来，下次这首歌进列表就显示中文。
  // 零额外请求，也不会被限流。
  // 2.4.22：条目里多了专辑名（l），旧条目不完整，换槽位让它们重新学一遍（每张歌单 1~2 个请求）
  var ZH_KEY = 'am-zh-name3:' + SESSION_SLOT; // 2.4.12 换了存法，旧槽位直接作废
  var ZH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
  var ZH_MAX = 6000;
  var zhName = {}, zhLoaded = false, zhSavedAt = 0, zhDirty = false, zhTimer = null;
  function zhStore() {
    if (zhLoaded) return zhName;
    zhLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(ZH_KEY, 'null'));
      if (saved && saved.m && Date.now() - (saved.at || 0) < ZH_TTL_MS) zhName = saved.m;
      // 5.0.4 迁移：m:1 是旧版「40 条一发、被 400 整批顶掉」时写下的假负缓存（很多歌国区其实有名字），
      // 一律丢掉，让它们重新问一次；新版负缓存写 m:2。
      var dropped = 0, ks0 = Object.keys(zhName || {});
      for (var z = 0; z < ks0.length; z++) {
        var v0 = zhName[ks0[z]];
        if (v0 && !v0.n && v0.m === 1) { delete zhName[ks0[z]]; dropped++; }
      }
      if (dropped) { try { lgWarn('AM 国区名：清掉 ' + dropped + ' 条旧版假负缓存，重新认一次'); } catch (eD) { } }
    } catch (e) { zhName = {}; }
    return zhName;
  }
  /** 真正落盘一次 */
  function zhFlush() {
    try {
      zhSavedAt = Date.now();
      zhDirty = false;
      var ks = Object.keys(zhName);
      if (ks.length > ZH_MAX) {
        for (var i = 0; i < ks.length - ZH_MAX; i++) delete zhName[ks[i]];
      }
      coda.storage.set(ZH_KEY, JSON.stringify({ at: zhSavedAt, m: zhName }));
    } catch (e) { }
  }
  // 2.4.23：以前这里「3 秒内再学直接 return」，而 dirty 标记根本没有——
  // 一张歌单 33 首同时学到，只有第 1 条写进了盘，其余 32 条全丢，
  // 下次进同一张歌单又要重新发一轮目录请求（日志里「每次 1~2 个请求」就是它）。
  // 现在改成「先标脏 + 到点补写」：3 秒内的合并成一次写，一条都不丢。
  function zhSave() {
    try {
      zhDirty = true;
      if (Date.now() - zhSavedAt >= 3000) { zhFlush(); return; }
      if (zhTimer) return;
      zhTimer = setTimeout(function () {
        zhTimer = null;
        if (zhDirty) zhFlush();
      }, Math.max(300, 3000 - (Date.now() - zhSavedAt)));
      if (zhTimer && zhTimer.unref) zhTimer.unref();
    } catch (e) { }
  }
  function zhKeyFor(isrc, songId) {
    var ic = String(isrc || '').toUpperCase();
    if (ic) return 'i:' + ic;
    var id = String(songId || '');
    return /^\d+$/.test(id) ? 'id:' + id : '';
  }
  function zhHasHan(text) { return /[\u3400-\u9fff]/.test(String(text || '')); }
  /** 播放时学到「国区/港区叫这个名字」就记住，两种键都写一份，下次列表直接用 */
  function zhLearn(isrc, songId, name, artist, album) {
    try {
      var n = String(name || '').trim();
      if (!n || !zhHasHan(n)) return;
      zhStore();
      var a = String(artist || '').trim();
      var al = String(album || '').trim();
      var e = { n: n, a: a, l: al };
      var k1 = zhKeyFor(isrc, songId), k2 = /^\d+$/.test(String(songId || '')) ? 'id:' + String(songId) : '';
      if (k1) zhName[k1] = e;
      if (k2) zhName[k2] = { n: n, a: a, l: al };
      zhSave();
    } catch (e0) { }
  }
  /** 外区：有国区/港区的写法就用它做显示名；没学到就原样显示 */
  function zhLocalize(out, songId, isrc) {
    try {
      // 只有「确定是国区/港区」才跳过
      var sf = sfNowSync();
      if (/^(cn|hk)$/.test(sf)) return out;
      zhStore();
      var key = zhKeyFor(isrc, songId);
      if (!key) return out;
      var e = zhName[key];
      if (e && e.n) {
        out.title = e.n;
        // 2.4.24：只改第一位的名字，别把整串艺人压成一位——合唱/合辑条目（AM 给三位
        // 演唱者）压成一位后，跨源那边还是三位，署名人数门限会把这条录音判掉；
        // e.a 为空时也一律不动，原来这里会把艺人清成空数组，下游就没法认人了。
        if (e.a && out.artists && out.artists.length) {
          var first = out.artists[0] || {};
          var firstId = first.id || '';
          // 5.5.1：名字兜底 id 是按旧名字生成的，名字换成国区写法后要跟着换
          if (String(firstId).indexOf(SYNTH_ARTIST) === 0) firstId = synthArtistId(e.a);
          out.artists = [{ id: firstId, name: e.a }].concat(out.artists.slice(1));
        }
        // 2.4.22：专辑名一起换成国区写法（列表第二行是「艺人 - 专辑」）
        if (e.l && out.album && !zhHasHan(out.album.name || '')) {
          var albId = out.album.id;
          if (String(albId || '').indexOf(SYNTH_ALBUM) === 0) {
            albId = synthAlbumId(e.l, (out.artists && out.artists[0] && out.artists[0].name) || '');
          }
          out.album = { id: albId, name: e.l };
        }
      }
      return out;
    } catch (err) { return out; }
  }
  function song(item) {
    var a = item.attributes || {};
    var data = { kind: kindOf(item) };
    // 资料库曲目的 id 是 i.xxx，Apple 的资料库歌曲**没有 lyrics 关系**，
    // 取词只能用 catalog id；playParams.id 就是它，随 data 一起交给宿主，
    // 宿主播放队列回传时还能拿到，省掉一次换 id 的请求。
    var playParams = a.playParams || {};
    // 资料库曲目的 playParams.id 是 i.xxx，但 catalogId 字段单独给了目录 id；
    // 两处都收，宿主回传时收藏就能用目录 id 兜底。
    var playId = playParams.catalogId || playParams.id;
    if (playId && /^\d+$/.test(String(playId))) data.catalogId = String(playId);
    // 同一首曲目在不同接口里带两套 id：资料库/最近播放给 iTunes 时代的持久 id
    // （长负数、超过 int32），目录与歌单给目录 id。宿主判断「有没有喜欢」是把
    // track.id 丢进 likedTrackIDs 里查，两套 id 对不上，播放页的星就永远是空心的。
    // 有目录 id 就统一折成目录 id，各条路径就一致了。
    // 三种形态并存：资料库 id（i.xxx）、iTunes 持久 id（长负数/超 int32）、目录 id。
    // 宿主只按 track.id 查「喜欢」集合，评分接口在真机上又只吃目录 id，
    // 所以只要有目录 id 就一律折成目录 id，全链路只有一套 id。
    // 原版专辑页按「碟号 + 轨号」排序、有歌词的曲子给歌词入口，这些字段接口一直带，
    // 以前没往上传，宿主就拿不到。
    if (a.trackNumber != null) data.trackNumber = a.trackNumber;
    if (a.discNumber != null) data.discNumber = a.discNumber;
    if (a.hasLyrics != null) data.hasLyrics = !!a.hasLyrics;
    if (a.releaseDate) data.releaseDate = a.releaseDate;
    // 无损 / 高解析度无损 / 杜比全景声：catalog 侧要 ?extend=audioTraits 才返回，
    // 列表接口一律不带。有就原样交给宿主，播放页/详情页的音质标识靠它。
    if (a.audioTraits && a.audioTraits.length) data.audioTraits = a.audioTraits.slice();
    var songId = String(item.id);
    if (data.catalogId && songId !== data.catalogId) {
      // 这里是最省事的换算来源：资料库列表/歌单曲目本来就带着 catalogId，
      // 顺手记进记忆表，宿主之后拿 i.xxx 点收藏就不用再看网络。
      catIdRemember(songId, data.catalogId);
      songId = data.catalogId;
    }
    var sIsrc = realIsrc(a.isrc);
    // 1.7.0：每扫到一条目录曲目就记下「这只 isrc 在当前区服是哪个 id」，
    // 换区回来才有办法把星对上（见 isrcCatLearn 上面的注释）。
    // 只记「目录行」：资料库曲目（i.xxx）的 isrc 是凭据，它记的目录 id 属于
    // 当初把它收藏进资料库的那个区服，拿它当当前区服的 id 会把对照表写脏
    // （1.7.0 首次实测就踩到：港区收藏的歌把 us 映射写成了港区 id）。
    if (sIsrc && !/^i\./.test(String(item.id || ''))) {
      try { isrcCatLearn(sIsrc, sfNowSync(), data.catalogId || songId); } catch (e) { }
    }
    // 5.2.8：专辑关系只有专辑/搜索接口带，歌单、榜单、资料库都没有。
    // 见到 id 就记进记忆；缺 id 的按记忆同步补上（命中缓存零请求），
    // 这样宿主拿到的 track.album.id 不为 0，播放页的封面才是可点的。
    var albRef = relAlbum(item);
    try { albumMemoLoadSaved(); } catch (eAlbL) { }
    var albCid = /^\d+$/.test(String(songId)) ? String(songId) : (data.catalogId || '');
    if (albRef && albRef.id) {
      if (albCid) { albumById[albCid] = { id: String(albRef.id), name: albRef.name || '' }; try { albumMemoSave(); } catch (eAlbS) { } }
      // 顺手把「专辑名 + 艺人名 → id」记进倒排表，下次同样的列表接口（不带 albums 关系）也能同步补
      try { albIdxSet(albRef.name, a.artistName, albRef.id); } catch (eAlbI) { }
    } else if (albCid && albumById[albCid] && albumById[albCid].id) {
      albRef = { id: String(albumById[albCid].id), name: (albRef && albRef.name) || albumById[albCid].name || '' };
    } else if (albRef && albRef.name) {
      // 5.5.0：只有专辑名（歌单/榜单/资料库都不给 albums 关系）→ 翻倒排表拿 id，
      // 命中就当场补，宿主那一行的封面/专辑名立刻可点，零请求。
      try {
        var vHit = albIdxGet(albRef.name, a.artistName);
        if (vHit && vHit.id) albRef = { id: String(vHit.id), name: albRef.name };
      } catch (eAlbV) { }
    }
    if (albRef && albRef.name && !/^\d+$/.test(String(albRef.id || '')) && !/^l\./.test(String(albRef.id || ''))) {
      // 5.5.1：名字有、目录 id 怎么都拿不到（跨区独占/外区歌单/资料库旧条目）——
      // 给一个名字兜底 id，宿主那一行的封面和专辑名才能点；打开时按名字现查。
      albRef = { id: synthAlbumId(albRef.name, a.artistName), name: albRef.name };
    }
    return zhLocalize({
      id: songId,
      title: a.name || '',
      artists: relArtists(item),
      album: albRef,
      durationMs: a.durationInMillis || undefined,
      isrc: sIsrc,
      // 5.3.0：尺寸交给 coverPx() 统一定，播放页和列表行拿到的是同一张图。
      coverUrl: resolveArtwork(a.artwork),
      data: data,
    }, songId, sIsrc);
  }

  function descriptionOf(d) {
    if (!d) return undefined;
    if (typeof d === 'string') return d;
    return d.standard || d.description || d.short || undefined;
  }

  function playlist(item) {
    var a = item.attributes || {};
    var tracksRel = item.relationships && item.relationships.tracks;
    var tracks = (tracksRel && tracksRel.data) || [];
    var total = tracksRel && tracksRel.meta && tracksRel.meta.total;
    // The list endpoint strips the tracks relationship, and library playlist
    // attributes carry no trackCount; fall back to attributes then loaded rows.
    if (total == null) total = a.trackCount != null ? a.trackCount : tracks.length;
    var out = {
      id: String(item.id),
      title: a.name || '',
      coverUrl: resolveArtwork(a.artwork),
      trackCount: total,
      description: descriptionOf(a.description),
      creatorName: a.curatorName || a.artistName || undefined,
      // 1.6.9：宿主 ScriptPlatform.canSubscribe 的判定是「pluginData 里没有 _kind 才允许收藏」。
      // type 只要不是 'playlist'，宿主就记成 _kind=chart，而 chart 一律禁用「收藏歌单」——
      // Apple 的编辑歌单（每周热门 / 年度最热）都带 isChart:true，星标因此永远是灰的。
      type: 'playlist',
      data: { kind: kindOf(item) },
    };
    // 原版歌单页头的几行：最近修改时间、是否公开、能不能编辑 / 删除
    if (a.lastModifiedDate) out.lastModified = Date.parse(a.lastModifiedDate);
    if (a.dateAdded) out.data.dateAdded = a.dateAdded;
    if (a.canEdit != null) out.data.canEdit = !!a.canEdit;
    if (a.canDelete != null) out.data.canDelete = !!a.canDelete;
    if (a.isPublic != null) out.data.isPublic = !!a.isPublic;
    // 有曲目明细时算总时长，原版标题下会写「约 1 小时 12 分钟」
    var dur = 0;
    for (var ti = 0; ti < tracks.length; ti++) {
      var dm = tracks[ti].attributes && tracks[ti].attributes.durationInMillis;
      if (dm) dur += dm;
    }
    if (dur) out.durationMs = dur;
    return out;
  }

  /** 1.3.7 歌单收藏：Apple 里「收藏歌单」就是把歌单加进资料库（目录 id pl.xxx → 资料库 id p.xxx）。
   *  宿主的歌单收藏状态读 Playlist.isSubscribed（1.6.8 查证）；写入走 mutations@1.subscribePlaylist。
   *  这里维护一张「目录 id → 资料库 id」的短缓存，列表/详情标心、取消收藏都靠它。 */
  var libPlIndex = null; libPlRowsCache = null;
  var LIBPL_TTL_MS = 8 * 1000;
  // 资料库歌单的 playParams 里不一定会带 catalogId，所以带上 include=catalog 取关系数据兜底，
  // 两条路都拿不到才认不出「这个资料库歌单对应哪个目录歌单」。
  // 1.5.4：include=catalog 只是「额外关系」，一次网络抖动不该让它永久失效——
  // 之前做成一次性开关，抖一次之后所有资料库歌单都认不出目录 id，
  // 「国语流行不能取消收藏」就是这么来的。改成 3 分钟冷却。
  var includeCatBrokenAt = 0;
  var INCLUDE_CAT_COOLDOWN = 3 * 60 * 1000;
  // 1.5.7：资料库歌单列表在「打开歌单」这一条路上会被问两次（索引一次、喜爱歌单一次），
  // 顺手缓存 8 秒并共用同一个在途请求，打开歌单能省掉一次 0.6 秒的往返。
  var libPlRowsCache = null;
  var libPlRowsInflight = null;
  // 1.6.6 提速：列表本身 30 分钟都不会变（改收藏时我们自己会主动作废），
  // 冷启动先用上次落盘的那份立刻出图，再在后台刷新，打开歌单不再先等一次 0.7 秒。
  // 1.9.2：资料库「专辑」列表同样缓存：宿主一次刷新会连着问好几遍，
  // 每遍都是一次 0.9~1.1 秒的往返。收藏/取消专辑会把这个缓存一起作废。
  // 1.5.2：专辑/艺人这两个列表跟歌单列表一个道理——每次冷启动都要发一轮 0.9 秒的请求，
  // 而这俩列表十几分钟都不变。落一份，进来先给上次的，后台再换新。
  var LIBROWS_PERSIST_TTL_MS = 30 * 60 * 1000;
  function libRowsPersistKey(kind) { return 'am-librows-' + kind + ':' + SESSION_SLOT + ':' + acctId(); }
  function libRowsPersistSave(kind, rows) {
    try {
      if (!rows || !rows.length) return;
      coda.storage.set(libRowsPersistKey(kind), JSON.stringify({ at: Date.now(), rows: rows.slice(0, 300) }));
    } catch (e) { }
  }
  function libRowsPersistTake(kind) {
    try {
      var saved = JSON.parse(coda.storage.get(libRowsPersistKey(kind), 'null'));
      if (!saved || !saved.rows || !saved.rows.length) return null;
      if (Date.now() - (saved.at || 0) > LIBROWS_PERSIST_TTL_MS) return null;
      return saved.rows;
    } catch (e) { return null; }
  }
  var libRowsPending = {};
  /** 后台换新：宿主已经拿到旧的了，这一轮悄悄更新，下次刷新就是新的 */
  function libRowsRefresh(kind, run) {
    if (libRowsPending[kind]) return;
    libRowsPending[kind] = true;
    Promise.resolve().then(run).then(function (rows) {
      if (rows && rows.length) libRowsPersistSave(kind, rows);
    }).catch(function () { }).then(function () { libRowsPending[kind] = false; });
  }
  var ALBUM_ROWS_TTL_MS = 45 * 1000;
  var albumRowsCache = null;
  var LIBPL_ROWS_TTL_MS = 45 * 1000;
  var LIBPL_ROWS_PERSIST_TTL_MS = 30 * 60 * 1000;
  var libPlRowsLoaded = false;
  function libPlRowsPersistKey() { return 'am-libpl-rows:' + SESSION_SLOT + ':' + acctId(); }
  /** 落盘只留后面真正用到的字段，别把整包 JSON 塞进存储 */
  function libPlRowsTrim(rows) {
    var out = [];
    for (var i = 0; i < (rows || []).length; i++) {
      var r = rows[i] || {};
      var at = r.attributes || {};
      var rel = r.relationships && r.relationships.catalog && r.relationships.catalog.data;
      var slim = { id: String(r.id || ''), attributes: { name: at.name || '', tags: at.tags || [] } };
      if (at.playParams && at.playParams.catalogId) slim.attributes.playParams = { catalogId: String(at.playParams.catalogId) };
      if (rel && rel[0] && rel[0].id) slim.relationships = { catalog: { data: [{ id: String(rel[0].id) }] } };
      if (slim.id) out.push(slim);
    }
    return out;
  }
  function libPlRowsLoadSaved() {
    if (libPlRowsLoaded) return;
    libPlRowsLoaded = true;
    try {
      var saved = JSON.parse(coda.storage.get(libPlRowsPersistKey(), 'null'));
      // 1.9.2：空列表一律当没缓存。以前一次失败的 0 条会被写盘，重启后先拿「空」画一版，
      // 音乐库只剩「喜爱歌曲」一张卡，看起来就是歌单全丢了。
      if (saved && saved.rows && saved.rows.length && Date.now() - (saved.at || 0) < LIBPL_ROWS_PERSIST_TTL_MS) {
        // 落盘那份也要剔掉刚取消收藏的（否则重启后它又占一张卡片）
        var savedRows = saved.rows;
        try {
          savedRows = savedRows.filter(function (x) { return !plIsGone(String((x && x.id) || '')); });
        } catch (e) { }
        libPlRowsCache = { at: 0, rows: savedRows };   // at=0：内存里算过期，下面会顺手刷新
      }
    } catch (e) { /* 存坏了就当没有 */ }
  }
  /** 1.7.1：资料库歌单去重（资料库副本那一层）。
   *  判据一：同目录 id——同一条编辑歌单在两个区服各订阅一次，名字一个简体一个繁体。
   *  判据二：同封面基址，且曲目数对得上（相差 40% 以内或有一边还没数）——
   *  和下面 plDedupeSameContent 同一套口径，避免把共用模板封面的两张不同歌单并掉。 */
  function libPlDedupeKey(row, catOf) {
    if (!row) return '';
    var cat = String((catOf && catOf[String(row.id || '')]) || '');
    if (cat) return 'cat:' + cat;
    var base = plArtBase(row.coverUrl || '');
    return base ? 'cv:' + base : '';
  }
  function libPlSameContent(a, b, key) {
    if (!a || !b) return false;
    if (String(key).indexOf('cat:') === 0) return true;
    var n1 = Number(a.trackCount) || 0, n2 = Number(b.trackCount) || 0;
    if (!n1 || !n2) return true;
    return Math.min(n1, n2) / Math.max(n1, n2) >= 0.6;
  }
  function dedupeLibPlaylists(rows, catOf, favId) {
    var out = [], byKey = {}, dropped = 0, mergedCats = [];
    for (var i = 0; i < (rows || []).length; i++) {
      var r = rows[i];
      if (!r) continue;
      if (favId && String(r.id) === String(favId)) { out.push(r); continue; }
      var k = libPlDedupeKey(r, catOf);
      if (!k) { out.push(r); continue; }
      var prev = byKey[k];
      if (!prev) { byKey[k] = r; out.push(r); continue; }
      if (!libPlSameContent(prev, r, k)) { out.push(r); continue; }   // 同封面但首数差太多：两张不同歌单
      dropped++;
      // 并卡时把两条语言名都记到封面基址下：换到简体区就用简体那条、换到繁体区就用
      // 繁体那条，一个汉字都是 Apple 自己写的，不用联网也不用机器转换。
      try {
        plAliasAdd(nmRowCover(prev), prev && prev.title);
        plAliasAdd(nmRowCover(r), r && r.title);
      } catch (eA) { }
      var mc = String((catOf && catOf[String((prev && prev.id) || '')]) || (catOf && catOf[String(r.id || '')]) || '');
      // 留下哪一条都得知道自己的目录 id，否则「按区服改名」这一步会漏掉它
      if (mc && catOf) {
        if (!catOf[String(prev.id || '')]) catOf[String(prev.id || '')] = mc;
        if (!catOf[String(r.id || '')]) catOf[String(r.id || '')] = mc;
      }
      if (mc && mergedCats.indexOf(mc) < 0) mergedCats.push(mc);
      if ((Number(r.trackCount) || 0) > (Number(prev.trackCount) || 0)) {
        var pos = out.indexOf(prev);
        if (pos >= 0) out[pos] = r;
        byKey[k] = r;
      }
    }
    if (dropped) {
      try { lgWarn('AM 资料库：同一条歌单并掉 ' + dropped + ' 张（不同区服重复订阅）'); } catch (e) { }
    }
    return { rows: out, cats: mergedCats };
  }

  /* 1.7.3：资料库歌单的卡名跟「当前内容区服」走。
   *  资料库条目记的是「当初订阅时那个区的语言」——国区订的叫「粤语情歌精选」，
   *  港区订的叫「廣東情歌精選」。同一条歌单被并成一张后，名字留哪条都是别人的语言。
   *  做法：`/v1/me/library/playlists/<p.xxx>?include=catalog` 拿到**当前区服**的目录名
   *  （句柄换区后 Apple 返回的就是本区那条），按「区服|资料库 id」落盘缓存 6 小时。
   *  这一发只在后台打，前台不等；下一次刷新直接用缓存名，所以换区后 1~2 秒内换名。 */
  // 2.4.18：收藏页（音乐库）固定按国区取名字/取数，国区没有的再问港区。
  // 以前是「跟当前内容区走」：切到美区，收藏页的歌单名就变成英文/繁体，看着不像自己的库。
  // 2.4.21：全部统一国区，不再用港区兜底（用户要求：不要港区兜底）。
  var LIB_SF = 'cn';
  function libSfNow() { return LIB_SF; }
  function libSfChain() { return [LIB_SF]; }

  /* 2.4.26 锁国区：切外区只换「推荐 + 搜索」，点进去以后一律按国区 -----------
   * 用户的规矩：内容区只影响推荐歌单流和搜索流；进歌单、进艺人、进专辑、放歌、
   *  取词这些「点进去之后」的事全部走国区。三层做法：
   *   1) 目录详情（歌单/专辑/艺人）取数顺序改成 国区 → 记过的归属区 → 内容区 → 美区；
   *   2) 国区没有这个 id（外区独占、外区 id）就按封面在国区认亲，换成国区那条再取；
   *   3) 曲目名字按 isrc 锁成国区写法，放歌时跨源匹配认的就是国区那条录音。
   * 认不出来也不让页面变空：最后仍回落到内容区，日志写明「国区没有」。
   * 「跟随账号地区」不算切区（内容区＝账号区），一律不掺和。
   */
  var CN_SF = 'cn';
  function detailLockOn() {
    var forced = '';
    try { forced = String(FORCE_STOREFRONT || REGION_OVERRIDE || ''); } catch (e) { forced = ''; }
    return !!forced && forced !== CN_SF;
  }
  /** 收藏里的歌：只认国区目录 id */
  function libCatFor(isrc) { return isrcCatFor(isrc, LIB_SF); }
  /** 收藏页里只按国区打目录请求 */
  async function libApiCatalog(tail, opts) {
    var chain = libSfChain(), lastErr = null;
    for (var i = 0; i < chain.length; i++) {
      try {
        var j = await api('/v1/catalog/' + chain[i] + tail, opts || {});
        if (j) { lastCatalogStorefront = chain[i]; return j; }
      } catch (e) { lastErr = e; }
    }
    if (lastErr) throw lastErr;
    return null;
  }
  // 2.4.28：include=catalog 被整片拒绝（400/403）的账，按账号记两小时，别再逐张卡去撞
  var INCCAT_KEY = 'am-inccat';
  function incCatBad() {
    try {
      var j = JSON.parse(coda.storage.get(INCCAT_KEY + ':' + SESSION_SLOT, 'null'));
      return !!(j && j.at && Date.now() - j.at < 2 * 3600 * 1000);
    } catch (e) { return false; }
  }
  function incCatMark() {
    try { coda.storage.set(INCCAT_KEY + ':' + SESSION_SLOT, JSON.stringify({ at: Date.now() })); } catch (e) { }
  }
  var PLNAME_KEY = 'am-plname';
  var PLNAME_TTL_MS = 6 * 60 * 60 * 1000;
  var PLNAME_KICK_MAX = 8;
  var plNameCache = null, plNameSaveAt = 0, plNameInflight = {};
  function plNameMap() {
    if (plNameCache) return plNameCache;
    plNameCache = {};
    try {
      var j = JSON.parse(coda.storage.get(PLNAME_KEY, '{}'));
      if (j && typeof j === 'object') plNameCache = j;
    } catch (e) { }
    return plNameCache;
  }
  /** 返回 null = 这个区还没查过；'' = 查过但没有本区目录名（自建歌单等）；其余是名字 */
  function plNameGet(sf, plid) {
    var e = plNameMap()[sf + '|' + plid];
    if (!e || Date.now() - (e.t || 0) > PLNAME_TTL_MS) return null;
    return typeof e.n === 'string' ? e.n : null;
  }
  function plNameSet(sf, plid, name) {
    var m = plNameMap();
    m[sf + '|' + plid] = { n: String(name || ''), t: Date.now() };
    if (Date.now() - plNameSaveAt < 5 * 1000) return;   // 2.4.28：60 秒太长，重启前没写盘的条目会白问一遍
    plNameSaveAt = Date.now();
    try { coda.storage.set(PLNAME_KEY, JSON.stringify(m)); } catch (e) { }
  }
  /** 兜底：include=catalog 被拒（非会员常见）时，拿这首歌单现在的名字去本区搜一次，
   *  按封面基址认（同一条歌单各区封面同一张），认不出来再按繁简归一后的名字认。 */
  // ---- 同一条歌单的「各区语言名」别名表（1.7.6） --------------------------
  // 资料库里同一条编辑歌单会出现简体名和繁体名两条（各区收藏时写下的），并卡时把
  // 两条名字都记在封面基址下。切到简体区就用简体那条、切到繁体区就用繁体那条——
  // 一个汉字都是 Apple 自己写的，不做机器转换，不会翻错字，也不用发请求。
  var PLALIAS_KEY = 'am-plalias';
  var plAliasCache = null;
  function plAliasMap() {
    if (plAliasCache) return plAliasCache;
    plAliasCache = {};
    try {
      var j = JSON.parse(coda.storage.get(PLALIAS_KEY, '{}'));
      if (j && typeof j === 'object') plAliasCache = j;
    } catch (e) { }
    return plAliasCache;
  }
  function plAliasAdd(coverBase, title) {
    var k = String(coverBase || ''), t = String(title || '').trim();
    if (!k || !t || t.length > 120) return;
    var m = plAliasMap();
    var a = m[k];
    if (!Array.isArray(a)) a = m[k] = [];
    for (var i = 0; i < a.length; i++) if (a[i] === t) return;
    if (a.length >= 4) return;
    a.push(t);
    try { coda.storage.set(PLALIAS_KEY, JSON.stringify(m)); } catch (e) { }
  }
  function nmArtBase(u) {
    var s0 = String(u || '');
    if (!s0) return '';
    var m0 = /^(.*?\.(?:jpg|jpeg|png|webp))(?=\/|$)/i.exec(s0);
    return m0 ? m0[1].toLowerCase() : s0.toLowerCase();
  }
  /** 一行歌单（宿主归一过的或 Apple 原始行）的封面基址 */
  function nmRowCover(r) {
    if (!r) return '';
    var u = r.coverUrl || r.artworkUrl ||
      (r.attributes && r.attributes.artwork && (r.attributes.artwork.url || r.attributes.artwork)) ||
      (r.data && (r.data.coverUrl || r.data.artworkUrl)) || '';
    try { u = resolveArtwork(u) || u; } catch (e) { }
    return nmArtBase(u);
  }
  function plAliasList(coverBase) {
    var a = plAliasMap()[String(coverBase || '')];
    return Array.isArray(a) ? a : [];
  }
  /** 当前区服要哪一种字形：cn/sg 简体、hk/tw/mo 繁体，其它区服不认识（返回 false） */
  function plScriptWant(sf) {
    if (/^(cn|sg)$/i.test(String(sf || ''))) return 's';
    if (/^(hk|tw|mo)$/i.test(String(sf || ''))) return 't';
    return '';
  }
  /** 从「现名 + 别名」里挑出符合当前区服字形的那一条；已经是它或挑不到就返回 '' */
  function plAliasPick(sf, coverBase, title) {
    var want = plScriptWant(sf);
    if (!want) return '';
    var t = String(title || '');
    var cands = [t].concat(plAliasList(coverBase));
    for (var i = 0; i < cands.length; i++) {
      var c = String(cands[i] || '');
      if (!c || !/[\u3400-\u9fff]/.test(c)) continue;
      var isSimp = relayToSimplified(c) === c;
      if ((want === 's') !== isSimp) continue;   // 字形对不上就跳过
      return c === t ? '' : c;
    }
    return '';
  }
  async function plNameSearchDiag(sf, title, coverBase, types) {
    var out = { name: '', n: -1, first: '', err: '' };
    if (!sf || !title) return out;
    var ty = types || 'playlists';
    try {
      var j = await api('/v1/catalog/' + sf + '/search', {
        quiet: true, timeout: 8000,
        query: { term: String(title).slice(0, 120), types: ty, limit: '10' },
      });
      var rows = (j && j.results && j.results[ty] && j.results[ty].data) || [];
      out.n = rows.length;
      out.first = rows.length ? String((rows[0].attributes || {}).name || '') : '';
      var i, a, nm;
      if (coverBase) {
        for (i = 0; i < rows.length; i++) {
          a = rows[i].attributes || {};
          if (plArtBase(resolveArtwork(a.artwork)) === coverBase) { out.name = String(a.name || ''); return out; }
        }
      }
      var want = relayToSimplified(String(title)).replace(/\s+/g, '').toLowerCase();
      if (!want) return out;
      for (i = 0; i < rows.length; i++) {
        a = rows[i].attributes || {};
        nm = relayToSimplified(String(a.name || '')).replace(/\s+/g, '').toLowerCase();
        if (nm && (nm === want || nm.indexOf(want) === 0 || want.indexOf(nm) === 0)) { out.name = String(a.name || ''); return out; }
      }
      return out;
    } catch (e) {
      out.err = String((e && (e.status || e.code)) || '') + ':' + String((e && e.message) || '');
      return out;
    }
  }
  function plNameFetch(sf, plid, row) {
    var k = sf + '|' + plid;
    if (plNameInflight[k]) return plNameInflight[k];
    plNameInflight[k] = (async function () {
      var nm = '', via = '', incErr = '', sch = null;
      try {
        var cb1 = nmRowCover(row);
        var terms1 = [];
        var t1 = String((row && row.title) || '');
        if (t1) terms1.push(t1);
        var al1 = plAliasList(cb1);
        for (var ta = 0; ta < al1.length && terms1.length < 2; ta++) {
          if (al1[ta] && terms1.indexOf(al1[ta]) < 0) terms1.push(al1[ta]);
        }
        var tried1 = [];
        for (var tb = 0; tb < terms1.length; tb++) {
          sch = await plNameSearchDiag(sf, terms1[tb], cb1);
          if (sch.name) { nm = sch.name; via = 'search'; break; }
          tried1.push('搜「' + terms1[tb] + '」' + (sch.err ? '失败 ' + sch.err : '得 ' + sch.n + ' 条' + (sch.first ? '（' + sch.first + '）' : '')));
        }
        incErr = tried1.join(' · ') || '无可搜名';
      } catch (eS) { }
      if (!nm && !incCatBad()) try {
        // 用 apiRaw：api() 前面有一道「这个账号没资料库权限」的短路闸门，会把请求直接
        // 挡在本地（日志里显示 HTTPunsupported），看不到 Apple 到底回什么。
        var r0 = await apiRaw('/v1/me/library/playlists/' + plid, { query: { include: 'catalog' } });
        var j = {};
        try { j = JSON.parse(await r0.text()); } catch (e0) { j = {}; }
        if (!r0.ok) {
          incErr += ' · include=HTTP' + String(r0.status || '?');
          // 2.4.28：这个账号的 include=catalog 经常会整片回 400（真机日志里
          // 「include=HTTP400」一天刷十几次，每张卡白烧一个请求），记两小时不再问。
          if (r0.status === 400 || r0.status === 403) incCatMark();
        }
        else {
          var it = (j && j.data && j.data[0]) || null;
          var rel = it && it.relationships && it.relationships.catalog && it.relationships.catalog.data;
          nm = (rel && rel[0] && rel[0].attributes && rel[0].attributes.name) || '';
          if (nm) via = 'include=catalog';
          else incErr += ' · include=无目录名';
        }
      } catch (e) { incErr += ' · include=ERR' + String((e && (e.status || e.code)) || '?'); }
      if (!nm && sf === LIB_SF) {
        // 2.4.21：不再拿港区名字顶上（用户要求统一国区）。国区取不到就保留原名。
        incErr += ' · 国区取不到名';
      }
      try {
        lgWarn('AM 资料库：卡名查询 ' + plid + '（' + sf + '）' +
          (nm ? '→「' + nm + '」走 ' + via : '取不到本区名，保留原名 · ' + incErr));
      } catch (eL) { }
      plNameSet(sf, plid, nm);
      delete plNameInflight[k];
      return nm;
    })();
    return plNameInflight[k];
  }
  /** 前台：把已经缓存的本区名按上去（0 请求） */
  function plNamesApply(rows) {
    var sf = libSfNow();
    if (!sf) {
      // 冷启动时店面可能还没解析完（真机上首页那条请求慢一点就会这样）：
      // 先把店面拉起来，这一帧不记事，下一次刷新就能套上卡名。
      try { storefront().catch(function () { }); } catch (e) { }
      return;
    }
    for (var i = 0; i < (rows || []).length; i++) {
      var id = String((rows[i] && rows[i].id) || '');
      if (!/^p\./.test(id)) continue;
      var nm = plNameGet(sf, id);
      var cbA = nmRowCover(rows[i]);
      if (!nm) {
        // 中文区服：用并卡时记下的另一语言名，按字形挑（不联网、不会翻错字）
        nm = plAliasPick(sf, cbA, rows[i].title);
      }
      if (!nm && !plScriptWant(sf)) {
        // 非中文区服（日/韩/美…）：实测 include=catalog 不会把名字译成本区语言，
        // 那就统一成简体中文。优先用并卡时记下的**Apple 自己那条简体名**
        // （「廣東情歌精選」机器转出来是「广东情歌精选」，而 Apple 国区叫「粤语情歌精选」，
        //  不能拿机器转换冒充），只有没记到简体别名时才退回逐字转。
        var tA = String(rows[i].title || '');
        if (/[\u3400-\u9fff]/.test(tA)) {
          var alA = plAliasList(cbA);
          for (var ai = 0; ai < alA.length; ai++) {
            var cA = String(alA[ai] || '');
            if (!cA || cA === tA || !/[\u3400-\u9fff]/.test(cA)) continue;
            if (relayToSimplified(cA) !== cA) continue;   // 只要 Apple 写的简体那条
            nm = cA;
            break;
          }
          if (!nm) {
            var sA = relayToSimplified(tA);
            if (sA && sA !== tA) nm = sA;
          }
        }
      }
      if (!nm) continue;
      if (String(rows[i].title || '') === nm) continue;
      try {
        lgWarn('AM 资料库：卡名跟区服走「' + rows[i].title + '」→「' + nm + '」（' + sf +
          (plNameGet(sf, id) ? ' · 本区目录名' : (plScriptWant(sf) ? ' · 本区字形' : ' · 简体中文')) + '）');
      } catch (e) { }
      rows[i].title = nm;
    }
  }
  /** 后台：还没查过的那几张，一次最多补 8 个，串行排队，不拖前台 */
  function plNamesKick(rows) {
    var sf = libSfNow();
    if (!sf) return;
    var n = 0;
    for (var i = 0; i < (rows || []).length && n < PLNAME_KICK_MAX; i++) {
      var row = rows[i] || {};
      var id = String(row.id || '');
      if (!/^p\./.test(id)) continue;
      if (plNameGet(sf, id) !== null) continue;
      if (/喜爱|喜欢|favorite|favourite|liked/i.test(String(row.title || ''))) { plNameSet(sf, id, ''); continue; }
      // 中文区服的卡名靠并卡时记下的别名就能挑，不用联网
      if (plScriptWant(sf)) continue;
      // 非中文区服：中文标题已统一成简体，问了 Apple 也不会给本区语言名；
      // 只有纯外文标题（ANPANMAN Essentials 这类）才值得去本区目录搜一次
      if (/[\u3400-\u9fff]/.test(String(row.title || ''))) continue;
      n++;
      plNameFetch(sf, id, row).catch(function () { });
    }
  }

  /* 2.4.19：收藏页的专辑卡名也锁国区（国区没有这张→港区）。
   *  资料库专辑的标题是「当初收藏时那个区的语言」，会员账号在美国店面拿到的
   *  就是英文名。这里按封面基址在国区目录里认一次（封面各区同一张），
   *  认出来才换名，认不出保留原名；结果按「国区|专辑 id」缓存 6 小时。 */
  var ALBNAME_KEY = 'am-albname';
  var albNameLogged = {};
  var albNameCache = null, albNameSaveAt = 0, albNameInflight = {};
  function albNameMap() {
    if (albNameCache) return albNameCache;
    albNameCache = {};
    try {
      var j = JSON.parse(coda.storage.get(ALBNAME_KEY, '{}'));
      if (j && typeof j === 'object') albNameCache = j;
    } catch (e) { }
    return albNameCache;
  }
  function albNameGet(sf, id) {
    var e = albNameMap()[sf + '|' + id];
    if (!e || Date.now() - (e.t || 0) > PLNAME_TTL_MS) return null;
    return typeof e.n === 'string' ? e.n : null;
  }
  function albNameSet(sf, id, name) {
    var m = albNameMap();
    m[sf + '|' + id] = { n: String(name || ''), t: Date.now() };
    if (Date.now() - albNameSaveAt < 60 * 1000) return;
    albNameSaveAt = Date.now();
    try { coda.storage.set(ALBNAME_KEY, JSON.stringify(m)); } catch (e) { }
  }
  function albNameFetch(sf, id, row) {
    var k = 'alb:' + sf + '|' + id;
    if (albNameInflight[k]) return albNameInflight[k];
    albNameInflight[k] = (async function () {
      var nm = '';
      try {
        var title = String((row && row.title) || '');
        var artist = String((row && row.artists && row.artists[0] && row.artists[0].name) || '');
        var term = title + (artist && artist !== title ? ' ' + artist : '');
        var dg = await plNameSearchDiag(sf, term, nmRowCover(row), 'albums');
        nm = dg.name || '';
      } catch (e) { }
      // 2.4.21：不再用港区专辑名兜底（统一国区）
      try {
        lgWarn('AM 资料库：专辑名锁国区 ' + id + '（' + sf + '）' +
          (nm ? '→「' + nm + '」' : '→国区没有，保留原名'));
      } catch (eL) { }
      albNameSet(sf, id, nm);
      delete albNameInflight[k];
      return nm;
    })();
    return albNameInflight[k];
  }
  function albNamesApply(rows) {
    for (var i = 0; i < (rows || []).length; i++) {
      var one = rows[i] || {};
      var id = String(one.id || '');
      if (!id) continue;
      var nm = albNameGet(LIB_SF, id);
      if (!nm) continue;
      if (String(one.title || '') === nm) continue;
      // 3.4.1：同一个专辑名每次刷资料库都会再算一遍，日志一次会话记一行就够，别刷屏
      if (!albNameLogged[id + '|' + nm]) {
        albNameLogged[id + '|' + nm] = 1;
        try {
          lgWarn('AM 资料库：专辑卡名「' + one.title + '」→「' + nm + '」（国区）');
        } catch (e) { }
      }
      one.title = nm;
    }
  }
  /* 2.4.20：收藏页里点进歌单/专辑，曲目也锁国区。
   *  以前只锁了卡片名，点进去那 33 首还是美区目录的英文名（The Day It Rained），
   *  宿主拿英文名去问二十几个音源，全部「没有找到同一首歌」——听着就是「无法播放」。
   *  做法：按 isrc 在国区目录认一遍（一次最多 40 个，1~2 个请求），认到的把
   *  国区/港区那条的歌名、艺人名写回行里；国区没有这条录音的再问港区。
   *  内容区本来就是国区/港区时整段跳过（名字已经是中文）。 */
  /** 5.0.4：把「已经学到的国区名字」套到这批行上（同步、零请求）。
   *  歌单详情、榜单、资料库三处共用；只有真正发请求的部分才放在 libTracksLock 里。 */
  function zhApplyRowNames(rows) {
    if (!rows || !rows.length) return 0;
    var sf0 = sfNowSync();
    if (!sf0 || sf0 === CN_SF) return 0;
    zhStore();
    var hit0 = 0;
    for (var ri = 0; ri < rows.length; ri++) {
      var row0 = rows[ri] || {};
      var at0 = row0.attributes || row0;
      var is0 = realIsrc(at0.isrc || row0.isrc || '');
      var k0 = zhKeyFor(is0, row0.id);
      var e0 = k0 ? zhName[k0] : null;
      if (!e0 || !e0.n) continue;
      if (at0.name !== e0.n) { at0.name = e0.n; hit0++; }
      if (e0.a) {
        at0.artistName = e0.a;
        var relA0 = row0.relationships && row0.relationships.artists && row0.relationships.artists.data;
        if (relA0 && relA0.length) {
          for (var ra0 = 0; ra0 < relA0.length; ra0++) {
            if (relA0[ra0] && relA0[ra0].attributes) relA0[ra0].attributes.name = e0.a;
          }
        }
        row0.artists = [{ id: ((row0.artists && row0.artists[0] && row0.artists[0].id) ||
          (relA0 && relA0[0] && relA0[0].id) || ''), name: e0.a }];
      }
      if (e0.l) {
        at0.albumName = e0.l;
        var relAl0 = row0.relationships && row0.relationships.albums && row0.relationships.albums.data;
        if (relAl0 && relAl0[0] && relAl0[0].attributes) relAl0[0].attributes.name = e0.l;
      }
    }
    return hit0;
  }
  /** 5.0.4：一批 isrc 里还没学到国区名字的，后台按 isrc 去国区批量问一遍。
   *  这是「外区歌单曲名对不上中文音源」的正解：外区一条录音的 isrc 是同一个，
   *  国区目录按 filter[isrc] 一次能换回 40 条（实测 us《The Day It Rained》→
   *  国区《那天下雨了》，Jay Chou → 周杰伦）。学到的名字既当显示名，也当宿主
   *  拿去跨源匹配的查询词。一批 40 个、一次最多 120 个、一分钟只跑一轮。 */
  var zhFillAt = 0, zhFillBusy = false;
  /** 5.0.4：按 isrc 在一个区服批量取名字（一次 ≤40 条）。返回 { ok, learned }：
   *  ok 表示这一批真的问到了（网络/限流失败一律 false，不写负缓存）。 */
  async function zhBatchNames(sf, isrcs, dry) {
    var out = { ok: false, learned: 0, asked: {}, names: {} };
    if (!sf || !isrcs || !isrcs.length) return out;
    // 5.0.4 实测两条硬约束：
    //   ① filter[isrc] 一次最多 25 条，第 26 条起 Apple 直接 400（以前攒 40 条 → 整批作废）；
    //   ② 单发 25 条要 0.2~1.1 秒（抖动大），但 4 发并发打完 100 首只要 ~230ms。
    // 所以按 25 切块、4 路并发。
    var uniq = [], seen = {};
    for (var i = 0; i < isrcs.length; i++) {
      var is0 = realIsrc(isrcs[i]);
      if (!is0 || seen[is0]) continue;
      seen[is0] = 1; uniq.push(is0);
    }
    var chunks = [];
    for (var o = 0; o < uniq.length; o += 25) chunks.push(uniq.slice(o, o + 25));
    var okAll = true, learned = 0, asked = {}, idx = 0;
    var runOne = async function () {
      while (idx < chunks.length) {
        var my = chunks[idx++];
        try {
          var j = await api('/v1/catalog/' + sf + '/songs', {
            quiet: true, timeout: 4000,
            query: { 'filter[isrc]': my.join(','), limit: '50' },
          });
          var rr = dataList(j);
          for (var m = 0; m < my.length; m++) asked[my[m]] = 1;
          for (var x = 0; x < rr.length; x++) {
            var a = rr[x].attributes || {};
            var is = realIsrc(a.isrc);
            if (!is || uniq.indexOf(is) < 0) continue;
            if (!zhHasHan(a.name)) continue;   // 外区名也是外文就别覆盖
            // 5.0.8：港区兜底给的是繁体（我懷念的/說謊者），拿去匹配音源时简体源对不上。
            // 落盘前统一转简体：显示和匹配用同一份简体名，国区名天然就是简体，口径一致。
            var nmX = sf === 'hk' ? relayToSimplified(a.name) : a.name;
            if (dry) out.names[is] = { id: String(rr[x].id || ''), n: nmX, a: a.artistName, l: a.albumName };
            else zhLearn(is, String(rr[x].id || ''), nmX, a.artistName, a.albumName);
            learned++;
          }
        } catch (e) { okAll = false; }
      }
    };
    var wings = [], nw = Math.min(4, chunks.length);
    for (var w = 0; w < nw; w++) wings.push(runOne());
    try { await Promise.all(wings); } catch (e2) { }
    out.ok = okAll; out.learned = learned; out.asked = asked;
    return out;
  }
  /** 5.0.4：国区没有这条录音（或国区给的名字还是外文）时，用港区兜底。
   *  港区曲库对华人歌手最全，给的是繁体中文名——比外区的英文/罗马字强得多，
   *  搜索时还会再转简体。 */
  function zhStillMiss(isrcs) {
    var left = [];
    zhStore();
    for (var i = 0; i < (isrcs || []).length; i++) {
      var is = realIsrc(isrcs[i]);
      if (!is) continue;
      var k = zhKeyFor(is, '');
      var e = k ? zhName[k] : null;
      if (e && e.n) continue;
      if (e && e.m === 1) continue;   // 旧版假负缓存，视为没问过
      left.push(is);
    }
    return left;
  }
  /** 5.0.4：页面返回前当场补名（带预算）。只为「马上要显示的这批行」发请求：
   *  最多 40 条，国区一发、港区兜底一发；学到的名字立刻能套到行上。
   *  和 zhFillBackfill 的分工是「首屏要不要等」——这里等，那边不等。 */
  async function zhFillNow(list, budget) {
    var sf0 = sfNowSync();
    if (!sf0 || sf0 === CN_SF) return 0;
    if (!list || !list.length) return 0;
    // 5.0.7：拉丁店面（us/gb/jp 这些）的内容大多在国区/港区没上架，套名这轮基本全空手，
    // 等满整个预算纯属白等。上限收到 260ms，没学到的交给 zhFillBackfill 后台慢慢补
    // （实测美区榜单这轮从 360 打到 260，页面少等 100ms，名字照样在后台补齐）。
    if (!CJK_SF[String(sf0).toLowerCase()] && (budget || 500) > 260) budget = 260;
    var work = (async function () {
      var got = 0, t0 = Date.now();
      var miss = zhStillMiss(list).slice(0, 100);
      if (!miss.length) return 0;
      // 5.0.6 提速：港区查询和国区查询【同时发】，只等慢的那一个，
      // 不再「国区整轮跑完 → 才排队问港区」。落名顺序仍然是国区优先：
      // 国区有汉字名就直接用，港区那批只在国区没名字的 isrc 上落盘（dry 先不写）。
      // 用户定的显示顺序：国区 → 港区 → 这个歌单所属的原本区服（原名）。
      var pHk = zhBatchNames('hk', miss, true).catch(function () { return { learned: 0, names: {}, asked: {} }; });
      var a = await zhBatchNames(LIB_SF, miss);
      got += a.learned;
      var left = zhStillMiss(miss);
      if (left.length && (budget || 500) - (Date.now() - t0) > 90) {
        var b = await pHk, bn = b.names || {};
        for (var q = 0; q < left.length; q++) {
          var isH = left[q], hitH = bn[isH];
          if (!hitH || !hitH.n) continue;
          zhLearn(isH, hitH.id, hitH.n, hitH.a, hitH.l);
          got++;
        }
      }
      if (got) { try { zhSave(); } catch (e) { } }
      return got;
    })();
    try { await raceMs(work, budget || 500, null); } catch (e0) { }
    try { zhApplyRowNames(list); } catch (e1) { }
    return 1;
  }

  function zhFillBackfill(list) {
    if (!list || !list.length) return;
    var now0 = Date.now();
    if (zhFillBusy || now0 - zhFillAt < 60 * 1000) return;
    zhFillAt = now0;
    zhFillBusy = true;
    var queue = list.slice(0, 120);
    (async function () {
      var miss = [], seenB = {};
      zhStore();
      for (var i = 0; i < queue.length; i++) {
        var is = realIsrc(queue[i]);
        if (!is || seenB[is]) continue;
        seenB[is] = 1;
        var kb = zhKeyFor(is, '');
        var eb = kb ? zhName[kb] : null;
        if (eb && (eb.n || eb.m)) continue;      // 学到了，或者已经问过「国区没有」
        miss.push(is);
      }
      var got = 0, allOk = true;
      for (var o = 0; o < miss.length; o += 25) {
        var one = await zhBatchNames(LIB_SF, miss.slice(o, o + 25));
        got += one.learned;
        if (!one.ok) allOk = false;
        if (o + 25 < miss.length) await new Promise(function (r) { setTimeout(r, 120); });
      }
      // 5.0.4：国区给不出的（国区没上、或国区名字也是外文）用港区兜底
      var leftHk = zhStillMiss(miss);
      var hkOk = true;
      for (var o2 = 0; o2 < leftHk.length; o2 += 25) {
        var two = await zhBatchNames('hk', leftHk.slice(o2, o2 + 25));
        got += two.learned;
        if (!two.ok) hkOk = false;
        if (o2 + 25 < leftHk.length) await new Promise(function (r) { setTimeout(r, 120); });
      }
      // 两个区都真的问过、还是没名字，才记「这歌就是没有中文名」，下次不再问
      if (allOk && hkOk) {
        var still = zhStillMiss(miss);
        for (var c = 0; c < still.length; c++) {
          var kc = zhKeyFor(still[c], '');
          if (kc && !zhName[kc]) zhName[kc] = { n: '', m: 2 };
        }
      }
      try { zhSave(); } catch (eS) { }
      zhFillBusy = false;
      if (got && pluginHandle && pluginHandle.changed) {
        try { lgWarn('AM 国区名：后台补齐 ' + got + ' 首的外区标题'); } catch (eL) { }
        try { pluginHandle.changed(); } catch (eCh) { }
      }
    })();
  }
  /** 这批行里所有还没学到国区名的 isrc（给 zhFillBackfill 排队用） */
  function zhMissIsrcs(rows) {
    var out = [], seenM = {};
    zhStore();
    for (var i = 0; i < (rows || []).length; i++) {
      var one = rows[i] || {};
      var at = one.attributes || one;
      var is = realIsrc(at.isrc || one.isrc || '');
      if (!is || seenM[is]) continue;
      seenM[is] = 1;
      var k = zhKeyFor(is, '');
      var e = k ? zhName[k] : null;
      if (e && (e.n || e.m)) continue;
      out.push(is);
    }
    return out;
  }

  async function libTracksLock(rows) {
    if (!rows || !rows.length) return rows;
    var sfNow = sfNowSync();
    // 2.4.26：只有内容区就是国区才不用锁（港区也锁：用户要的是「点进去全部国区」）
    if (!sfNow || sfNow === CN_SF) return rows;
    var list = [], seen = {};
    for (var i = 0; i < rows.length; i++) {
      var at = (rows[i] && rows[i].attributes) || rows[i] || {};
      var is = realIsrc(at.isrc || (rows[i] && rows[i].isrc) || '');
      if (!is || seen[is]) continue;
      seen[is] = 1;
      list.push(is);
    }
    if (list.length) {
      // 5.0.3：锁国区名字要按 isrc 去国区查（冷启动可能好几跳）。给 500ms 软预算，
      // 超时就先按现有名字把页面交出去，认到的名字会落进 zhName 缓存，下次打开直接命中。
      // 5.0.6：并发批量实测 100 首国区命名 ~230ms，620ms 的软预算等于白等；收到 420 仍留一倍抖动余量。
      // 5.0.7：拉丁店面（us/gb/jp…）里这批 isrc 绝大多数在国区/港区没上架，认名这轮基本空手，
      // 等满 420ms 纯属白等（实测美区 60 首歌单「锁名」段吃满 463ms）。收到 260ms，
      // 没认到的交给下面 zhFillBackfill 后台补——回头再进来就是缓存命中。
      var lockBudget = CJK_SF[String(sfNow).toLowerCase()] ? 420 : 260;
      try { await raceMs(libNameResolve(list), lockBudget, null); } catch (e) { }
    }
    var hit = zhApplyRowNames(rows);
    // 5.0.4：预算内没认完的（100 首的外区歌单基本都会超），后台按 isrc 批量补；
    // 补完让宿主重取一次，从此这张歌单显示国区写法、拿去跨源匹配的也是国区写法。
    try { zhFillBackfill(zhMissIsrcs(rows)); } catch (eZf) { }
    if (hit) {
      try { lgWarn('AM 资料库：曲目锁国区 ' + hit + '/' + rows.length + ' 首改成国区写法'); } catch (eL) { }
    }
    return rows;
  }
  /** 2.4.21：把一批 isrc 的**国区歌名**补进显示名表。
   *  2.4.20 的坑：isrc→国区目录 id 这张表早就填满了（1.7.0 起就记），
   *  于是「按 isrc 认一遍」这一步全都判定「已认过，跳过」，一次请求都不发，
   *  名字永远学不到，列表照旧英文。现在分两路：手上已有国区 id 的直接按 ids
   *  取名字（一次 40 个），没有 id 的才按 isrc 认（认的同时就会记名）。 */
  async function libNameResolve(list) {
    zhStore();
    var ids = [], idOwner = {}, byIsrc = [], seenId = {};
    for (var i = 0; i < (list || []).length; i++) {
      var is = realIsrc(list[i]);
      if (!is) continue;
      var kz = zhKeyFor(is, '');
      if (kz && zhName[kz]) continue;           // 名字已有（含「国区没有」的负缓存）
      var cid = libCatFor(is);
      if (cid) {
        if (!seenId[cid]) { seenId[cid] = 1; ids.push(cid); idOwner[cid] = is; }
      } else byIsrc.push(is);
    }
    var learned = 0, askedId = {};
    // A. 国区 id 已知 → 按 ids 批量要名字
    for (var o = 0; o < ids.length; o += 40) {
      var chunk = ids.slice(o, o + 40);
      try {
        // 4.9.5：这一发顺手把艺人关系一起要回来（include=artists 不额外计价）。
        // 以前名字这一发和紧接着「补艺人 id」那一发是同一批 id 的两次往返：
        // 真机进专辑 14 首，两次各 1.2~1.3 秒，等于每开一张碟白等一整跳。
        var j = await api('/v1/catalog/' + LIB_SF + '/songs', {
          quiet: true, timeout: 4000, query: { ids: chunk.join(','), include: 'artists,albums' },
        });
        var rr = dataList(j);
        for (var x = 0; x < rr.length; x++) {
          var a = rr[x].attributes || {};
          var cat = String(rr[x].id || '');
          // 5.5.0：资料库/歌单曲目的专辑 id 就是靠这一发带回来的（include=albums 不额外计价）
          try { albMemoSeed(cat, rr[x], LIB_SF); } catch (eAlbN) { }
          var own = idOwner[cat];
          if (!own) continue;
          zhLearn(own, cat, a.name, a.artistName, a.albumName);
          askedId[own] = 1;
          learned++;
          var relAx = rr[x].relationships && rr[x].relationships.artists && rr[x].relationships.artists.data;
          if (relAx && relAx.length) {
            artMemoSeed(cat, relAx.map(function (ax) {
              return { id: String(ax.id), name: (ax.attributes && ax.attributes.name) || '' };
            }));
          }
        }
      } catch (e) { }
    }
    // B. 国区 id 还不知道的 → 按 isrc 批量要国区名字（一发拿名字 + 国区 id，比先认 id 再取名少一跳）
    var asked = askedId;
    if (byIsrc.length) {
      // 5.0.6：国区/港区两批同时发（港区 dry 先不写），国区回来后再把港区补给它缺的那些。
      var pHk2 = zhBatchNames('hk', byIsrc, true).catch(function () { return { learned: 0, names: {}, asked: {} }; });
      try {
        var zb = await zhBatchNames(LIB_SF, byIsrc);
        learned += zb.learned;
        var a1 = zb.asked || {};
        for (var k1 in a1) if (a1[k1]) asked[k1] = 1;
      } catch (e2) { }
      var leftB = zhStillMiss(byIsrc);
      if (leftB.length) {
        try {
          var zb2 = await pHk2, bn2 = zb2.names || {};
          var a2 = zb2.asked || {};
          for (var kk in a2) if (a2[kk]) asked[kk] = 1;
          for (var qb = 0; qb < leftB.length; qb++) {
            var isB = leftB[qb], hitB = bn2[isB];
            if (!hitB || !hitB.n) continue;
            zhLearn(isB, hitB.id, hitB.n, hitB.a, hitB.l);
            learned++;
          }
        } catch (e2b) { }
      }
    }
    // 只给「这一趟真的问过、且国区/港区都没有汉字名」的写负缓存。
    // 5.0.4 的坑：以前不管成败一律写 m:1，一发超时就把整张歌单永久标成「国区没有」。
    zhStore();
    for (var n = 0; n < (list || []).length; n++) {
      var is3 = realIsrc(list[n]);
      if (!is3) continue;
      var k3 = zhKeyFor(is3, '');
      if (k3 && zhName[k3]) continue;
      if (!asked[is3]) continue;
      zhName[k3] = { n: '', m: 2 };
      learned++;
    }
    if (learned) { try { zhSave(); } catch (e3) { } }
    return learned;
  }
  /** 歌单/专辑详情页的大标题：没汉字又是外区，就按封面在国区认一次名字 */
  async function libTitleLock(out, item) {
    try {
      if (!out || /^(cn|hk)$/.test(sfNowSync())) return out;
      var t = String(out.title || '');
      if (!t || zhHasHan(t)) return out;
      var id = String(out.id || '');
      if (!id) return out;
      // 5.0.3：认标题要按封面去国区搜一次，给它 450ms 软预算——认不出来就先用原标题，
      // 认到的名字会进 plName 缓存，下次打开直接命中。
      var tBudget = CJK_SF[String(sfNowSync()).toLowerCase()] ? 450 : 300;
      var nm = await raceMs(plNameFetch(LIB_SF, id, { id: id, title: t, coverUrl: out.coverUrl }), tBudget, null);
      if (nm && nm !== t) {
        out.title = nm;
        try { lgWarn('AM 资料库：详情标题锁国区「' + t + '」→「' + nm + '」'); } catch (e) { }
      }
    } catch (e) { }
    return out;
  }
  function albNamesKick(rows) {
    var n = 0;
    for (var i = 0; i < (rows || []).length && n < 4; i++) {
      var one = rows[i] || {};
      var id = String(one.id || '');
      if (!id) continue;
      if (albNameGet(LIB_SF, id) !== null) continue;
      n++;
      albNameFetch(LIB_SF, id, one).catch(function () { });
    }
  }

  async function libPlRows(force) {
    libPlRowsLoadSaved();
    if (!force && libPlRowsCache && Date.now() - libPlRowsCache.at < LIBPL_ROWS_TTL_MS) return libPlRowsCache.rows;
    // 1.5.2：后台已经有一轮在刷新时，前台不该被它拖住——手上有旧的就先给旧的。
    // （以前这里直接等 inflight，后台预热一开就又把界面的 0 毫秒变回 0.4 秒。）
    if (libPlRowsInflight) {
      if (!force && libPlRowsCache && libPlRowsCache.rows && libPlRowsCache.rows.length) return libPlRowsCache.rows;
      return libPlRowsInflight;
    }
    var stale = libPlRowsCache && libPlRowsCache.rows;
    libPlRowsInflight = (async function () {
      try {
        var rows = null;
        if (Date.now() - includeCatBrokenAt > INCLUDE_CAT_COOLDOWN) {
          try {
            rows = await libraryAll('/v1/me/library/playlists', function (x) { return x; }, 500, { include: 'catalog' });
          } catch (e) {
            includeCatBrokenAt = Date.now();
          }
        }
        if (!rows) rows = await libraryAll('/v1/me/library/playlists', function (x) { return x; }, 500);
        // 1.8.1：刚取消收藏的条目 Apple 列表还会残留一两条（几十秒），不列卡片、不为它拉曲目（必 404）
        try {
          rows = (rows || []).filter(function (x) { return !plIsGone(String((x && x.id) || '')); });
        } catch (e) { }
        // 抓回 0 条而手上有旧的：多半是这轮撞上了权限/限流，别拿空表覆盖旧表
        if ((!rows || !rows.length) && stale && stale.length) rows = stale;
        libPlRowsCache = { at: Date.now(), rows: rows };
        if (rows && rows.length) {
          try { coda.storage.set(libPlRowsPersistKey(), JSON.stringify({ at: Date.now(), rows: libPlRowsTrim(rows) })); } catch (e) { }
        }
        return rows;
      } catch (e) {
        // 刷新失败但手上有旧的：先让界面用旧的，别把已收藏的状态清空
        if (stale) return stale;
        throw e;
      } finally {
        libPlRowsInflight = null;
      }
    })();
    // 用落盘旧数据时不要卡住调用方：先返回旧的，刷新在后台继续
    if (stale && !force) {
      libPlRowsInflight.catch(function () {});
      return stale;
    }
    return libPlRowsInflight;
  }
  // 1.6.6：歌单详情 + 曲目的短缓存（3 分钟、最多 8 个）。只存 Apple 原始 JSON，
  // 判心、歌手、时长每次都按当前数据重算，不会把旧的收藏状态钉死。
  var plDetailCache = {};
  var plDetailKeys = [];
  var PLDETAIL_TTL_MS = 3 * 60 * 1000;
  var PLDETAIL_MAX = 8;
  // 1.6.8 真机排查用：看过一次的歌单只打一行，确认宿主确实拿到了订阅状态
  var plSeenIds = {};

  /* 1.5.9：歌单详情落盘。外区歌单冷启动第一次点开要走「详情 + 若干页曲目」，
   *  重启 App 后内存缓存全空就重来一遍。这里把最近看过的 8 个歌单（含曲目）落盘，
   *  下次点开先给盘上这份（1ms 级），后台再核一次。 */
  var PLD_DISK_TTL_MS = 6 * 60 * 60 * 1000;
  var PLD_DISK_MAX = 8;
  function plDiskKey(key) { return 'am-pld:' + SESSION_SLOT + ':' + key; }
  function plDiskIndexKey() { return 'am-pld-idx:' + SESSION_SLOT; }
  /* 2.2.6：详情缓存必须带区服标签。
   *  同一条歌单 id 在每个区服是一份不同的对象：名字是本区语言、曲目也按本区授权发的。
   *  之前只按 id 存，港区看过的 A-List 在国区还能从盘上「1ms 命中」，标题就一直是英文。
   *  现在写的时候记下当时的区服，读的时候对不上就当没缓存（顺带把这条删掉）。 */
  function plSfNow() { try { return String(sfNowSync() || ''); } catch (e) { return ''; } }
  function plDiskPurge() {
    try {
      var idx = [];
      try { idx = JSON.parse(coda.storage.get(plDiskIndexKey(), '[]')) || []; } catch (e0) { idx = []; }
      for (var i = 0; i < idx.length; i++) { try { coda.storage.remove(plDiskKey(idx[i])); } catch (e1) { } }
      coda.storage.remove(plDiskIndexKey());
    } catch (e) { }
    try {
      if (typeof coda.storage.keys === 'function') {
        var all = coda.storage.keys() || [];
        for (var j = 0; j < all.length; j++) {
          var k = String(all[j] || '');
          if (k.indexOf('am-pld') === 0) { try { coda.storage.remove(k); } catch (e2) { } }
        }
      }
    } catch (e3) { }
  }
  function plDiskGet(key) {
    try {
      var saved = JSON.parse(coda.storage.get(plDiskKey(key), 'null'));
      if (!saved || !saved.item || Date.now() - (saved.at || 0) > PLD_DISK_TTL_MS) return null;
      var cur = plSfNow();
      if (cur && saved.sf && String(saved.sf) !== cur) {
        try { coda.storage.remove(plDiskKey(key)); } catch (eRm) { }
        return null;
      }
      return { at: saved.at || 0, item: saved.item, tracks: saved.tracks || [] };
    } catch (e) { return null; }
  }
  function plDiskSet(key, item, tracks) {
    try {
      var idx = [];
      try { idx = JSON.parse(coda.storage.get(plDiskIndexKey(), '[]')) || []; } catch (e0) { idx = []; }
      var trimmedTracks = [];
      for (var i = 0; i < (tracks || []).length && i < 400; i++) trimmedTracks.push(tracks[i]);
      coda.storage.set(plDiskKey(key), JSON.stringify({ at: Date.now(), sf: plSfNow(), item: item, tracks: trimmedTracks }));
      var next = [key];
      for (var j = 0; j < idx.length && next.length < PLD_DISK_MAX; j++) if (idx[j] !== key) next.push(idx[j]);
      // 超出上限的老条目顺手删掉，别把磁盘喂胖
      for (var k = PLD_DISK_MAX; k < idx.length; k++) { if (idx[k] !== key) { try { coda.storage.remove(plDiskKey(idx[k])); } catch (e2) { } } }
      coda.storage.set(plDiskIndexKey(), next);
    } catch (e) { }
  }

  /* 1.5.9：等不到就先用兜底值，别让「收藏索引 / 喜爱歌曲」把整页顶住。
   *  这些状态晚一两百毫秒对齐无所谓，页面先出来才要紧。 */
  function raceMs(p, ms, fb) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(fb); } }, ms);
      Promise.resolve(p).then(function (v) {
        if (!done) { done = true; clearTimeout(t); resolve(v); }
      }, function () {
        if (!done) { done = true; clearTimeout(t); resolve(fb); }
      });
    });
  }

  /** 1.5.9：盘上那份详情先用着，后台把详情和曲目重新拉一遍写回缓存 */
  var plWarmBusy = {};
  function plWarmCatalog(id) {
    if (!id || plWarmBusy[id]) return;
    plWarmBusy[id] = 1;
    (async function () {
      try {
        var json = await catalogFetch('playlists', id, { include: 'tracks' });
        var it = dataList(json)[0];
        if (!it) return;
        var sfv = lastCatalogStorefront || await storefront().catch(function () { return ''; });
        var tr = await playlistTracks(it, '/v1/catalog/' + sfv + '/playlists/' + id);
        if (detailLockOn() && lastCatalogStorefront !== CN_SF) {
          try { await libTracksLock(tr); } catch (eLk5) { }
        }
        plDetailSet('pl:' + id, it, tr);
      } catch (e) {
      } finally { delete plWarmBusy[id]; }
    })();
  }

  /* 3.4.1：歌单「点开慢」的真机账：60 首 563ms、100 首 1050ms，
   *  全压在「详情 + 曲目」那一整包往返上（蜂窝下一次 RTT 加一份大包的传输+解析）。
   *  列表一回来就把这几张歌单的详情在后台预热进内存和落盘，用户点进去直接命中缓存；
   *  已经新鲜的不再重复问，最多 8 张、彼此错开 400ms，别跟探索页抢带宽。 */
  var plPrefetchAt = 0;
  function prefetchPlaylistDetails(rows) {
    var list = rows || [];
    if (!list.length) return;
    var now = Date.now();
    if (now - plPrefetchAt < 60 * 1000) return;
    plPrefetchAt = now;
    var n = 0;
    for (var i = 0; i < list.length && n < 8; i++) {
      var row = list[i] || {};
      var id = String((row.data && row.data.catalogId) || row.id || '');
      if (id.indexOf('pl.') !== 0) continue;
      var hit = plDetailGet('pl:' + id) || plDiskGet('pl:' + id);
      if (hit && Date.now() - (hit.at || 0) < 30 * 60 * 1000) continue;   // 半小时内的是新的，够用了
      n++;
      (function (pid, delay) {
        if (typeof setTimeout === 'function') {
          setTimeout(function () { try { plWarmCatalog(pid); } catch (e) { } }, delay);
        } else { try { plWarmCatalog(pid); } catch (e) { } }
      })(id, 300 + n * 400);
    }
  }

  // 5.1.1：同一个歌单在同一瞬间被叫两次（卡片和详情页一起来）时共用同一发网络请求
  var plDetInflight = {};
  function plDetailGet(key) {
    var hit = plDetailCache[key];
    if (!hit) return null;
    if (Date.now() - hit.at > PLDETAIL_TTL_MS) {
      delete plDetailCache[key];
      var i = plDetailKeys.indexOf(key);
      if (i >= 0) plDetailKeys.splice(i, 1);
      return null;
    }
    // 2.2.6：内存这份同样要核区服，标签不对就当作没命中（详情会按本区重取一次）
    var cur = plSfNow();
    if (cur && hit.sf && String(hit.sf) !== cur) {
      delete plDetailCache[key];
      var i2 = plDetailKeys.indexOf(key);
      if (i2 >= 0) plDetailKeys.splice(i2, 1);
      return null;
    }
    return hit;
  }
  function plDetailSet(key, item, tracks) {
    plDetailCache[key] = { at: Date.now(), sf: plSfNow(), item: item, tracks: tracks };
    if (plDetailKeys.indexOf(key) < 0) plDetailKeys.push(key);
    while (plDetailKeys.length > PLDETAIL_MAX) delete plDetailCache[plDetailKeys.shift()];
    plDiskSet(key, item, tracks);
  }
  // 1.7.4：收藏/取消收藏之后必须把这份详情作废。否则宿主取消收藏成功、回头重取详情，
  // 拿到的还是「已收藏」那份缓存，星标立刻又变回实心，用户看到的就是点了没反应。
  function plDetailForget(key) {
    if (!key) return;
    delete plDetailCache[key];
    var i = plDetailKeys.indexOf(key);
    if (i >= 0) plDetailKeys.splice(i, 1);
  }
  // 1.7.4：刚被移出资料库的 p. 歌单，Apple 那边立刻就 404 了。宿主取消收藏后会回头
  // 再取一次详情，这时候不能报错、更不能报「已收藏」，就按「未收藏」给它一份干净详情，
  // 星标才能立刻变空心、还能再点回去收藏。
  var plGone = {};
  var PLGONE_TTL_MS = 5 * 60 * 1000;
  // 1.8.6：Apple 侧已经删掉、但列表接口还残留几天的 p. 歌单，光靠内存 5 分钟挡不住，
  // 会把「幽灵卡片」一直留在音乐库里。详情确认 404 之后把它落盘记住，列表里直接不列；
  // 重新收藏成功就立刻撤销这条标记。
  var PLGONE_PERSIST_TTL_MS = 7 * 24 * 3600 * 1000;
  var plGoneLoaded = false;
  function plGoneKey() { return 'am-plgone:' + String(SESSION_SLOT || 'am-session'); }
  function plGoneLoad() {
    if (plGoneLoaded) return;
    plGoneLoaded = true;
    try {
      var raw = coda.storage.get(plGoneKey(), null);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object') {
        for (var k in raw) { if (raw[k] && !plGone[k]) plGone[k] = Number(raw[k]) || Date.now(); }
      }
    } catch (e) { }
  }
  function plGoneSave() {
    try {
      var now = Date.now(), out = {};
      for (var k in plGone) {
        if (!plGone[k] || now - plGone[k] > PLGONE_PERSIST_TTL_MS) { delete plGone[k]; continue; }
        out[k] = plGone[k];
      }
      coda.storage.set(plGoneKey(), JSON.stringify(out));
    } catch (e) { }
  }
  function plMarkGone(id) {
    if (!id) return;
    plGoneLoad();
    plGone[String(id)] = Date.now();
    plGoneSave();
  }
  function plMarkBack(id) {
    if (!id) return;
    plGoneLoad();
    if (plGone[String(id)]) { delete plGone[String(id)]; plGoneSave(); }
  }
  // 1.3.6：单次 404 不算数。换区瞬间 / 令牌刚刷新时目录会抽风回 404，
  // 之前一次就直接清卡+打 7 天标记，歌单就再也回不来了。连中两次才动手。
  var pl404Miss = {};
  function pl404Strike(key) {
    var k = String(key || '');
    if (!k) return 1;
    var now = Date.now();
    var r = pl404Miss[k];
    if (!r || now - r.at > 10 * 60 * 1000) r = { n: 0, at: now };
    r.n++; r.at = now;
    pl404Miss[k] = r;
    return r.n;
  }
  function pl404Clear(key) { try { delete pl404Miss[String(key || '')]; } catch (e) { } }

  function plIsGone(id) {
    plGoneLoad();
    var t = id ? plGone[String(id)] : 0;
    if (!t) return false;
    if (Date.now() - t > PLGONE_PERSIST_TTL_MS) { delete plGone[String(id)]; plGoneSave(); return false; }
    return true;
  }

  async function libraryPlaylistIndex(refresh) {
    if (!refresh && libPlIndex && Date.now() - libPlIndex.at < LIBPL_TTL_MS) return libPlIndex;
    var out = { at: Date.now(), byId: {}, byIdCat: {}, byCat: {}, catList: {}, list: [] };
    try {
      var rows = await libPlRows(refresh);
      for (var i = 0; i < rows.length; i++) {
        var pid = String(rows[i].id || '');
        if (!pid) continue;
        var at = rows[i].attributes || {};
        var pp = at.playParams || {};
        var cat = String(pp.catalogId || '');
        if (!cat) {
          var rc = rows[i].relationships && rows[i].relationships.catalog && rows[i].relationships.catalog.data;
          if (rc && rc[0] && rc[0].id) cat = String(rc[0].id);
        }
        if (!cat) cat = plMapFor(pid);   // 1.6.6：以前认过的映射直接用
        else plMapLearn(pid, cat);       // 这次认出来了就记下来
        out.byId[pid] = 1;
        out.list.push({ id: pid, cat: cat, name: String(at.name || '') });
        if (cat) {
          // 反向表：宿主拿资料库 id（p.xxx）来收藏/取消收藏时靠它翻回目录 id
          if (!out.byIdCat[pid]) out.byIdCat[pid] = cat;
          if (!out.byCat[cat]) out.byCat[cat] = pid;
          (out.catList[cat] = out.catList[cat] || []).push(pid);
        }
      }
    } catch (e) { /* 取不到就按未收藏显示，别把整页弄崩 */ }
    libPlIndex = out;
    // 乐观标记的自愈：列表里已经出现就转正；超过 90 秒还没出现说明 Apple 其实没收录，
    // 清掉标记让心自己熄灭，别一直亮着骗人。
    try {
      var m = plLikedMap();
      var now = Date.now();
      var changed = false;
      Object.keys(m).forEach(function (cat) {
        if (out.byCat[cat] || out.byId[cat]) { delete m[cat]; changed = true; return; }
        if (now - m[cat] > 90 * 1000) {
          delete m[cat];
          changed = true;
          lgWarn('AM 歌单收藏：Apple 一直没收录 ' + cat + ' · 标记已清，可重新收藏');
        }
      });
      if (changed) plLikedSave();
    } catch (e) { /* 清理失败不影响列表 */ }
    return out;
  }
  /** 找出资料库里对应某个目录歌单的所有条目；名字只在没有 catalogId 的条目上兜底比对，
   *  避免把用户自己新建的同名歌单当成收藏目标。 */
  function libIdsForCat(index, cat, name) {
    var ids = [];
    if (!index) return ids;
    if (cat && index.catList && index.catList[cat]) {
      ids = index.catList[cat].slice();
    } else if (cat && index.byCat && index.byCat[cat]) {
      ids.push(index.byCat[cat]);
    }
    if (!ids.length && name && index.list) {
      for (var i = 0; i < index.list.length; i++) {
        if (!index.list[i].cat && index.list[i].name === name) ids.push(index.list[i].id);
      }
    }
    var seen = {}, uniq = [];
    for (var j = 0; j < ids.length; j++) {
      if (!seen[ids[j]]) { seen[ids[j]] = 1; uniq.push(ids[j]); }
    }
    return uniq;
  }

  /** 资料库专辑 / 艺人索引：目录 id ↔ 资料库 id。
   *  资料库列表本身不带 catalogId，但 include=catalog 的 relationships 里有；
   *  一次全量拉下来缓存 30 秒，专辑的「已加入资料库」、移出资料库、艺人关注状态都靠它，
   *  不用再逐条问详情（47 张专辑就是 47 次请求）。 */
  var libAlbIndex = null; albumRowsCache = null;
  var albSubBusy = {};   // 专辑收藏在途锁：防连点导致 Apple 建重复条目
  var libArIndex = null;
  // 15 秒太短：搜索页每换一个词、每切一次 tab 都要全量重拉一次（专辑索引 1.5 秒），
  // 自己就把请求打到限流。写操作（收藏/取消/移出资料库）都会主动清这两份缓存，
  // 所以放宽到 2 分钟只会让「别的设备刚改的状态」晚一两分钟出现，不会出现错标。
  var LIBITEM_TTL_MS = 120 * 1000;
  var libIncludeBroken = { albums: false, artists: false };
  function relCatalogId(row) {
    var pp = (row && row.attributes && row.attributes.playParams) || {};
    var cat = String(pp.catalogId || '');
    if (cat) return cat;
    var rc = row && row.relationships && row.relationships.catalog && row.relationships.catalog.data;
    if (rc && rc[0] && rc[0].id) return String(rc[0].id);
    return '';
  }
  async function libraryItemMap(kind, refresh) {
    var cached = kind === 'albums' ? libAlbIndex : libArIndex;
    if (!refresh && cached && Date.now() - cached.at < LIBITEM_TTL_MS) return cached;
    var out = { at: Date.now(), byCat: {}, byId: {}, list: [] };
    var ok = true;
    try {
      var extra = libIncludeBroken[kind] ? null : { include: 'catalog' };
      var rows;
      try {
        rows = await libraryAll('/v1/me/library/' + kind, function (x) { return x; }, 800, extra);
      } catch (e) {
        if (!extra) throw e;
        libIncludeBroken[kind] = true;
        rows = await libraryAll('/v1/me/library/' + kind, function (x) { return x; }, 800);
      }
      for (var i = 0; i < rows.length; i++) {
        var id = String(rows[i].id || '');
        if (!id) continue;
        var at = rows[i].attributes || {};
        var cat = relCatalogId(rows[i]);
        out.byId[id] = cat;
        if (cat && !out.byCat[cat]) out.byCat[cat] = id;
        out.list.push({ id: id, cat: cat, name: String(at.name || ''), artistName: String(at.artistName || '') });
      }
    } catch (e) {
      // 取不到就当没收藏，别把页面弄崩；但也别把这份空结果缓存起来——
      // 缓存期已经放宽到两分钟，一次抖动会让整页两分钟都标不出「已收藏」。
      ok = false;
    }
    out.failed = !ok;   // 读失败的空索引：调用方要知道「没读到」而不是「真没有」
    if (ok) {
      if (kind === 'albums') libAlbIndex = out; else libArIndex = out;
    }
    return out;
  }
  function libraryAlbumMap(refresh) { return libraryItemMap('albums', refresh); }
  /** 专辑在不在资料库：资料库 id 直接算在；目录 id 靠索引查 */
  async function albumInLibrary(al) {
    var id = keyOf(al);
    if (!id) return false;
    if (id.indexOf('l.') === 0) return true;
    var cat = catIdOfAny(al, id);
    if (!cat) return false;
    var map = await libraryAlbumMap();
    return !!map.byCat[cat];
  }
  /** 任意入参里能拿到的目录 id */
  function catIdOfAny(item, fallback) {
    var d = (item && item.data) || {};
    if (d.catalogId && /^\d+$/.test(String(d.catalogId))) return String(d.catalogId);
    var v = String(fallback || '');
    return /^\d+$/.test(v) ? v : '';
  }
  /** 歌单写操作后把相关缓存全部作废 */
  function invalidatePlaylistCaches() {
    libPlIndex = null; libPlRowsCache = null;
    libPlRowsCache = null;
    // 落盘那份也要一起作废，否则重启后先把「还没收藏」的旧列表当真的
    try { coda.storage.set(libPlRowsPersistKey(), 'null'); } catch (e) { /* 清不掉也没关系 */ }
    countDirty = true;
  }
  // 1.6.6：Apple 的 /v1/me/library/playlists 不返回 catalogId（带 include=catalog 也拿不到关系），
  // 资料库里那些「从目录收藏来的歌单」只能靠名字认出目录 id。以前认不出就一律当未收藏：
  // 歌单明明在资料库里，星还是空心；点一下又走「已在资料库」分支不再写入 —— 就是「点不了收藏」。
  // 这里记一份持久的「资料库 id ↔ 目录 id」映射，认对一次以后按 catalog id 判心直接命中。
  var plMap = null;
  function plMapAll() {
    if (!plMap) {
      try { plMap = JSON.parse(coda.storage.get('am-pl-map:' + SESSION_SLOT, '{}')) || {}; } catch (e) { plMap = {}; }
    }
    return plMap;
  }
  function plMapSave() {
    try {
      var m = plMapAll();
      var ks = Object.keys(m);
      if (ks.length > 300) { ks.sort(); while (ks.length > 300) delete m[ks.shift()]; }
      coda.storage.set('am-pl-map:' + SESSION_SLOT, JSON.stringify(m));
    } catch (e) { /* 存不进也不影响判心 */ }
  }
  function plMapFor(pid) { return plMapAll()[pid] || ''; }
  function plMapForget(pid) {
    var m = plMapAll();
    if (m[pid]) { delete m[pid]; plMapSave(); }
  }
  function plMapLearn(pid, cat) {
    if (!pid || !cat) return;
    var m = plMapAll();
    if (m[pid] === cat) return;
    m[pid] = cat;
    plMapSave();
  }
  /** 目录歌单 X 与资料库同名（无 catalogId）的歌单对上：记映射并把索引补好，星立刻点亮 */
  function plMapLearnByName(index, cat, title) {
    if (!index || !cat || !title) return '';
    var hit = '';
    for (var i = 0; i < (index.list || []).length; i++) {
      var row = index.list[i];
      if (row.cat || row.name !== title) continue;
      row.cat = cat;
      if (!index.byIdCat[row.id]) index.byIdCat[row.id] = cat;
      if (!index.byCat[cat]) index.byCat[cat] = row.id;
      var cl = index.catList[cat] = index.catList[cat] || [];
      if (cl.indexOf(row.id) < 0) cl.push(row.id);
      plMapLearn(row.id, cat);
      if (!hit) hit = row.id;
    }
    return hit;
  }
  // 1.7.3：宿主把歌单的 isLiked 当「我喜欢」的语义（PluginModels 里 isLiked:true 会落成
  // pluginData._liked），而 ScriptPlatform.canSubscribe 只要看见 _liked 就认定这是「我喜欢」，
  // 收藏星直接禁用、点了没反应。资料库里除了「喜爱歌曲」，别的歌单都只是「已收藏」，
  // 必须只用 isSubscribed 表达，isLiked 一律为假——否则用户取消不了收藏。
  function isFavLibraryRow(id, title, favId) {
    if (favId && String(id) === String(favId)) return true;
    return /喜爱歌曲|喜歡的歌曲|我喜欢的音乐|喜欢的音乐|favorites?|favourite|liked songs/i.test(String(title || ''));
  }
  function playlistLiked(pl, index) {
    var id = keyOf(pl);
    var d = (pl && pl.data) || {};
    var cat = String(d.catalogId || '');
    var title = (pl && pl.title) || '';
    // 资料库里认出来的映射优先（1.6.6）
    if (!cat && id && id.indexOf('p.') === 0) cat = plMapFor(id);
    if (index) {
      if (id && index.byId[id]) return true;
      if (cat && index.byCat[cat]) return true;
      if (id && index.byCat[id]) return true;
      // 名字对得上也算已收藏，并把映射记下来，下次按目录 id 命中
      if (title && libIdsForCat(index, cat, title).length) return true;
    }
    // Apple 已经收下、资料库列表还没刷新时也算已收藏，否则心会闪回空心
    if (cat && plLikedFresh(cat)) return true;
    if (id && plLikedFresh(id)) return true;
    return false;
  }
  // 「已提交但还没回读到」的目录歌单：短时间内重试只回读、不再 POST，
  // 否则 Apple 每次都会再建一个资料库副本（05:39 那两个多的歌单就是这么来的）。
  var plPending = null;
  var PLPEND_TTL = 90 * 1000;
  function plPendingMap() {
    if (!plPending) {
      try { plPending = JSON.parse(coda.storage.get('am-pl-pending', '{}')) || {}; } catch (e) { plPending = {}; }
    }
    return plPending;
  }
  function plPendingSave() {
    try {
      var m = plPendingMap();
      var ks = Object.keys(m);
      if (ks.length > 20) {
        ks.sort(function (a, b) { return m[a] - m[b]; });
        while (ks.length > 20) delete m[ks.shift()];
      }
      coda.storage.set('am-pl-pending', JSON.stringify(m));
    } catch (e) { /* 存储写不进也不影响收藏本身 */ }
  }
  function plPendingRemember(cat) { plPendingMap()[cat] = Date.now(); plPendingSave(); }
  function plPendingForget(cat) { var m = plPendingMap(); if (m[cat]) { delete m[cat]; plPendingSave(); } }
  function plPendingFresh(cat) { var t = plPendingMap()[cat] || 0; return !!t && Date.now() - t < PLPEND_TTL; }
  // Apple 加库成功后资料库列表不是立刻能读到（05:46 的日志：POST 成功、紧接着回读查不到、第二次点击才认出来）。
  // 这里记一份「已经写进 Apple、列表还没刷新」的乐观标记：期间列表/详情照常点亮，
  // 也不再重复 POST（重复写就是副本的来源）。回读确认后清掉。
  var plLiked = null;
  var PLLIKED_TTL = 30 * 1000;
  function plLikedMap() {
    if (!plLiked) {
      try { plLiked = JSON.parse(coda.storage.get('am-pl-liked', '{}')) || {}; } catch (e) { plLiked = {}; }
    }
    return plLiked;
  }
  function plLikedSave() {
    try {
      var m = plLikedMap();
      var ks = Object.keys(m);
      if (ks.length > 30) {
        ks.sort(function (a, b) { return m[a] - m[b]; });
        while (ks.length > 30) delete m[ks.shift()];
      }
      coda.storage.set('am-pl-liked', JSON.stringify(m));
    } catch (e) { /* 存储写不进也不影响收藏本身 */ }
  }
  function plLikedRemember(cat) { plLikedMap()[cat] = Date.now(); plLikedSave(); }
  function plLikedForget(cat) { var m = plLikedMap(); if (m[cat]) { delete m[cat]; plLikedSave(); } }
  function plLikedFresh(cat) { var t = plLikedMap()[cat] || 0; return !!t && Date.now() - t < PLLIKED_TTL; }

  /** 同一个目录歌单在资料库里出现多条（历史重复提交，或 favorites 与 library 各建一条）时
   *  留一条、其余删掉——原版 App 里出现两个同名歌单就是这么来的。 */
  async function plDedupe(cat, idx) {
    try {
      var list = (idx && idx.catList && idx.catList[cat]) || [];
      if (list.length < 2) return;
      for (var i = 1; i < list.length; i++) {
        try {
          await api('/v1/me/library/playlists/' + list[i], { method: 'DELETE' });
          lgWarn('AM 歌单收藏：去重删掉重复条目 ' + list[i]);
        } catch (e) { /* 删不掉就留着，下次再来 */ }
      }
      libPlIndex = null; libPlRowsCache = null;
    } catch (e) { /* 去重失败不影响收藏 */ }
  }

  /** favorites 打上之后在后台确认落地：先等列表/原版跟进，约 5 秒还没出现才补一记
   *  library 写入兜底。整个过程不阻塞界面。 */
  async function plBgConfirm(cat, title) {
    try {
      // 1.8.1：确认窗口从「6×800ms」改成退避（0.8 / 1.2 / 1.8 / 2.6 秒），
      // 覆盖同样的 ~6 秒，但少打两次整份资料库列表。
      var waits = [800, 1200, 1800, 2600];
      for (var i = 0; i < waits.length; i++) {
        await sleepMs(waits[i]);
        // 1.6.6：用户中途又取消了收藏（标记已撤）就立刻收手，
        // 否则这里稍后的「补写资料库」会把刚删掉的歌单又建一个副本回来
        if (!plPendingFresh(cat) && !plLikedFresh(cat)) {
          lgWarn('AM 歌单收藏：' + cat + ' 已被取消，后台确认停止');
          return;
        }
        var idx = await libraryPlaylistIndex(true);
        var got = libIdsForCat(idx, cat, title);
        if (got.length) {
          plPendingForget(cat);
          countDirty = true;
          plDedupe(cat, idx);
          lgWarn('AM 歌单收藏：' + cat + ' 已在资料库 ' + got[0] + ' · 原版已跟上');
          return;
        }
      }
      if (!plPendingFresh(cat) && !plLikedFresh(cat)) {
        lgWarn('AM 歌单收藏：' + cat + ' 已被取消，不再补写资料库');
        return;
      }
      // 1.8.1：favorites 回 200 但没进资料库时，补写必须两种写法都试——
      // 只有查询串的 POST 在这个账号上是「200 但无副作用」，带 JSON:API body 的才会真建条目。
      // 以前只发查询串、失败后日志写「稍后自动重试」却没有任何重试，用户就成了
      // 「星亮了、音乐库里找不到」。
      var wrote = false, wErr = '';
      var forms = [
        { method: 'POST', query: { 'ids[playlists]': cat } },
        { method: 'POST', query: { 'ids[playlists]': cat }, body: { data: [{ id: cat, type: 'playlists' }] } },
      ];
      for (var f = 0; f < forms.length && !wrote; f++) {
        try {
          await api('/v1/me/library', forms[f]);
          wrote = true;
          libPlIndex = null; libPlRowsCache = null;
        } catch (e) {
          wErr = String((e && (e.body || e.message)) || '');
          lgWarn('AM 歌单收藏：' + cat + ' 补写资料库写法#' + (f + 1) + ' 被拒 ' + wErr);
        }
      }
      lgWarn('AM 歌单收藏：' + cat + ' favorites 没落地 · 补写资料库 ' + (wrote ? '已提交' : ('失败 ' + wErr)));
      // 补写成功就再续一次乐观标记，等列表把新条目刷出来
      if (wrote) plLikedRemember(cat);
      for (var j = 0; j < 4; j++) {
        await sleepMs(900);
        var idx2 = await libraryPlaylistIndex(true);
        var got2 = libIdsForCat(idx2, cat, title);
        if (got2.length) {
          plPendingForget(cat);
          countDirty = true;
          plDedupe(cat, idx2);
          lgWarn('AM 歌单收藏：' + cat + ' 已加入资料库 ' + got2[0] + ' · 补写确认');
          return;
        }
      }
      // 1.8.8：Apple 有时把「重复收藏」当空操作（favorites 仍是已收藏、但资料库条目没了），
      // 这时先撤掉 favorites 再打一次，才会真的重建资料库条目。只在用户这次确实要收藏时做。
      if (plPendingFresh(cat) || plLikedFresh(cat)) {
        try {
          await api('/v1/me/favorites', { method: 'DELETE', query: { 'ids[playlists]': cat }, quiet: true });
          await sleepMs(600);
          await api('/v1/me/favorites', { method: 'POST', query: { 'ids[playlists]': cat }, quiet: true });
          libPlIndex = null; libPlRowsCache = null;
          lgWarn('AM 歌单收藏：' + cat + ' 撤掉 favorites 再打一次，等 Apple 重建条目');
          for (var k2 = 0; k2 < 4; k2++) {
            await sleepMs(900);
            var idx3 = await libraryPlaylistIndex(true);
            var got3 = libIdsForCat(idx3, cat, title);
            if (got3.length) {
              plPendingForget(cat);
              countDirty = true;
              plDedupe(cat, idx3);
              lgWarn('AM 歌单收藏：' + cat + ' 已加入资料库 ' + got3[0] + ' · 重打 favorites 确认');
              return;
            }
          }
        } catch (e) { lgWarn('AM 歌单收藏：' + cat + ' 重打 favorites 失败 ' + ((e && e.message) || '')); }
      }
      // 真的没落地：把乐观标记撤掉，别让星一直亮着骗人，下次点收藏会从头再走一遍
      plPendingForget(cat);
      plLikedForget(cat);
      countDirty = true;
      lgWarn('AM 歌单收藏：' + cat + '「' + title + '」补写后仍未落库 · 标记已撤，可再点一次收藏重试');
    } catch (e) { /* 后台确认失败不影响收藏结果 */ }
  }
  /** 1.8.1：内存缓存统一设个上限，长会话里别只涨不落。 */
  function capObj(o, max) {
    try {
      var ks = Object.keys(o);
      if (ks.length <= max) return;
      for (var i = 0; i < ks.length - max; i++) delete o[ks[i]];
    } catch (e) { }
  }
  function sweepCaches() {
    capObj(ratingCache, 500);
    capObj(libLibCache, 300);
    capObj(qualityCache, 800);
    capObj(previewCache, 200);
    capObj(avatarCache, 50);
    capObj(suggestCache, 100);
    capObj(plSeenIds, 300);
    try {
      var now = Date.now(), ks = Object.keys(plGone);
      for (var i = 0; i < ks.length; i++) if (now - plGone[ks[i]] > PLGONE_TTL_MS) delete plGone[ks[i]];
      capObj(plGone, 200);
    } catch (e) { }
  }
  function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function album(item) {
    var a = item.attributes || {};
    var out = {
      id: String(item.id),
      title: a.name || '',
      artists: relArtists(item),
      coverUrl: resolveArtwork(a.artwork),
      trackCount: a.trackCount,
      releaseDate: a.releaseDate ? Date.parse(a.releaseDate) : undefined,
      company: a.recordLabel || a.copyright || undefined,
      data: { kind: kindOf(item) },
    };
    if (a.dateAdded) out.data.dateAdded = a.dateAdded;
    // 5.5.0：见过的专辑就记进「专辑名 + 艺人名 → id」倒排表，之后歌单/榜单里
    // 同专辑的曲目不用发请求就能补上 album.id（点封面可跳专辑页）
    try { albIdxSet(a.name, a.artistName, item.id); } catch (eAL) { }
    // 原版专辑页会写「2001年9月14日 · 10 首 · 国语流行」和版权行，
    // 这些字段接口一直有，只是以前没往上带。
    if (a.copyright) out.copyright = a.copyright;
    if (a.recordLabel) out.recordLabel = a.recordLabel;
    if (a.genreNames && a.genreNames.length) out.genreNames = a.genreNames.slice(0, 3);
    if (a.upc) out.upc = a.upc;
    if (a.isSingle != null) out.isSingle = !!a.isSingle;
    var desc = descriptionOf(a.editorialNotes);
    if (desc) out.description = desc;
    return out;
  }

  /** 5.1.6：艺人官方字标（透明底白色 PNG）。要 .png，.jpg 会把透明底压成白底白字全看不见。 */
  // 宿主按整条 URL 当图片缓存键：一旦某次拿到的是没合成的原图，就会被永久复用。
  // 加一个机制版本号，换版即换键，逼宿主重新走一次网络请求。
  var LOGO_CACHE_V = '3';
  // 5.2.4：宿主 0.1.8-beta2 没有画字标的代码，只能让图本身带字标。
  // 下面是官方字标（musicContentColorLogoTrimmed）+ 官方艺人照片预先合好的 1200 方图。

  function artistLogo(a) {
    var ea = a && a.editorialArtwork;
    if (!ea) return '';
    var pick = ea.musicContentColorLogoTrimmed || ea.musicContentLogoTrimmed || ea.musicContentLogo;
    var url = pick && pick.url;
    if (!url) return '';
    var u = String(url).split('?')[0];
    u = u.replace('{w}x{h}', '1200x1200').replace('{w}', '1200').replace('{h}', '1200').replace('{f}', 'png');
    if (/\.jpe?g$/.test(u)) u = u.replace(/\.jpe?g$/, '.png');
    return u;
  }

  // 5.2.2：字标兜底。Apple 会间歇性不返回 editorialArtwork（真机实测同一个艺人
  // 隔半分钟重开又有、第一次就是空的），一没拿到宿主那一页就整块没有字标。
  // 三件套：落盘记住见过的字标地址 → 这次没给就用记下的 → 连记下的都没有才补请求。
  var ARTLOGO_KEY = 'am-artlogo:' + SESSION_SLOT;
  var artLogoMap = null, artLogoSavedAt = 0, artLogoDirty = false;
  function artLogoLoad() {
    if (artLogoMap) return artLogoMap;
    artLogoMap = {};
    try {
      var saved = JSON.parse(coda.storage.get(ARTLOGO_KEY, 'null'));
      if (saved && saved.m) for (var kLg in saved.m) if (saved.m[kLg]) artLogoMap[kLg] = saved.m[kLg];
    } catch (e) { }
    return artLogoMap;
  }
  function artLogoSave() {
    try {
      if (!artLogoDirty || Date.now() - artLogoSavedAt < 3000) return;
      artLogoSavedAt = Date.now();
      artLogoDirty = false;
      coda.storage.set(ARTLOGO_KEY, JSON.stringify({ at: Date.now(), m: artLogoMap }));
    } catch (e) { }
  }
  function artLogoRemember(id, url) {
    if (!id || !url) return;
    artLogoLoad();
    if (artLogoMap[id] === url) return;
    artLogoMap[id] = url;
    artLogoDirty = true;
    artLogoSave();
  }
  // 5.2.2：字标兜底。Apple 只对部分艺人、部分区服给 editorialArtwork，
  // 详情从国区取的时候常常整块没有字标（同一个艺人换区就有），宿主那一页就光秃秃。
  // 拿到过就落盘记住地址，之后零请求；确认六区都没有的艺人记 7 天，不再白问。
  var ARTLOGO_MISS_KEY = 'am-artlogo-miss:' + SESSION_SLOT;
  var artLogoMiss = null, artLogoMissSavedAt = 0, artLogoMissDirty = false;
  function artLogoMissLoad() {
    if (artLogoMiss) return artLogoMiss;
    artLogoMiss = {};
    try {
      var saved = JSON.parse(coda.storage.get(ARTLOGO_MISS_KEY, 'null'));
      if (saved && saved.m) for (var kM in saved.m) if (saved.m[kM]) artLogoMiss[kM] = saved.m[kM];
    } catch (e) { }
    return artLogoMiss;
  }
  function artLogoMissSave(force) {
    try {
      if (!artLogoMissDirty) return;
      if (!force && Date.now() - artLogoMissSavedAt < 3000) return;
      artLogoMissSavedAt = Date.now();
      artLogoMissDirty = false;
      coda.storage.set(ARTLOGO_MISS_KEY, JSON.stringify({ at: Date.now(), m: artLogoMiss }));
    } catch (e) { }
  }
  function artLogoMissRemember(id) {
    if (!id) return;
    artLogoMissLoad();
    artLogoMiss[id] = Date.now();
    artLogoMissDirty = true;
    artLogoMissSave(true);
  }
  /** 没字标就把 item.attributes.editorialArtwork 补上：落盘地址优先，其次六区并发问一次 */
  async function artLogoEnsure(id, item) {
    var a = item && item.attributes;
    if (!a || !id) return;
    var got = artistLogo(a);
    if (got) { artLogoRemember(id, got); return; }
    var cached = artLogoLoad()[id];
    if (cached) { a.editorialArtwork = { musicContentColorLogoTrimmed: { url: cached } }; return; }
    var misses = artLogoMissLoad();
    if (misses[id] && Date.now() - misses[id] < 7 * 864e5) return;
    var cur = '';
    try { cur = await storefront(); } catch (eSf) { cur = ''; }
    var sfs = [], cand = [cur, 'us', 'hk', 'kr', 'jp', 'gb'];
    for (var iSf = 0; iSf < cand.length; iSf++) {
      if (cand[iSf] && sfs.indexOf(cand[iSf]) < 0) sfs.push(cand[iSf]);
    }
    // 六个区并发问，取列表里靠前且真有字标的那个：比挨个串行快六倍，
    // 没有字标的艺人最坏也就多花「一次请求」的时间。
    var jobs = sfs.map(function (sfOne) {
      return apiRaw('/v1/catalog/' + sfOne + '/artists/' + id, { query: { extend: 'editorialArtwork' } })
        .then(function (r) { return r && r.ok ? r.text() : ''; })
        .then(function (t) {
          var j = t ? JSON.parse(t) : null;
          var it = j && dataList(j)[0];
          return { sf: sfOne, lg: (it && artistLogo(it.attributes || {})) || '' };
        })
        .catch(function () { return { sf: sfOne, lg: '' }; });
    });
    var res = null;
    try {
      res = await Promise.race([Promise.all(jobs), new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]);
    } catch (eAll) { res = null; }
    if (res) {
      for (var iRes = 0; iRes < res.length; iRes++) {
        if (res[iRes] && res[iRes].lg) {
          artLogoRemember(id, res[iRes].lg);
          a.editorialArtwork = { musicContentColorLogoTrimmed: { url: res[iRes].lg } };
          try { lgWarn('AM 字标：' + id + ' 由 ' + res[iRes].sf + ' 补回'); } catch (eLgl) { }
          return;
        }
      }
    }
    if (res) artLogoMissRemember(id);
    try { lgWarn('AM 字标：' + id + ' 六个区都没有字标，这一页按无字标渲染（记 7 天）'); } catch (eLg2) { }
  }

  // 字标地址随照片 URL 一起带给宿主（base64url，仅 ASCII 安全字符）：
  // 0.1.8-beta2 这类没有字标字段的宿主，由注入件在图片下载层把字标合成进照片。
  function b64url(s) {
    var t = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', o = '', i, n, c;
    var src = unescape(encodeURIComponent(s));
    for (i = 0; i < src.length; i += 3) {
      n = (src.charCodeAt(i) << 16) | ((src.charCodeAt(i + 1) || 0) << 8) | (src.charCodeAt(i + 2) || 0);
      c = ((i + 1 < src.length) ? 3 : (i + 2 < src.length ? 2 : 1));
      o += t.charAt((n >> 18) & 63) + t.charAt((n >> 12) & 63) + (c > 1 ? t.charAt((n >> 6) & 63) : '') + (c > 2 ? t.charAt(n & 63) : '');
    }
    return o;
  }

  function artist(item) {
    var a = item.attributes || {};
    var out = {
      id: String(item.id),
      name: a.name || '',
      coverUrl: resolveArtwork(a.artwork),
      data: { kind: kindOf(item) },
    };
    // 官方字标（brand wordmark）：只有带 extend=editorialArtwork 才返回，
    // musicContentColorLogoTrimmed 是透明底白色 PNG。
    var lg = artistLogo(a);
    if (lg) {
      out.logoUrl = lg;
      if (out.coverUrl) out.coverUrl += (out.coverUrl.indexOf('?') >= 0 ? '&' : '?') + 'coda-logo=' + b64url(lg) + '&coda-lv=' + LOGO_CACHE_V;
    }
    if (a.genreNames && a.genreNames.length) out.genreNames = a.genreNames.slice(0, 3);
    var desc = descriptionOf(a.editorialNotes);
    if (desc) out.description = desc;
    return out;
  }

  function dataList(json) {
    return (json && json.data) || [];
  }

  // Pull every content item out of the recommendation groups. The public docs
  // nest them under `relationships.contents`; older/internal responses may use
  // `relationships.playlists`, so we read both.
  var suggestCache = {};   // 搜索联想：term -> { at, terms }
  var homeSongsCache = { at: 0, items: [] };
  /** 首页/「现在就听」的歌曲位：推荐歌曲 + 编辑货架歌曲，去重后取前 N 首 */
  var homeSongsPending = null;
  async function homeSongs(limit) {
    limit = limit || 12;
    var now = Date.now();
    if (homeSongsCache.items.length && now - homeSongsCache.at < 3 * 60 * 1000) {
      return homeSongsCache.items.slice(0, limit);
    }
    if (homeSongsPending) return (await homeSongsPending).slice(0, limit);
    homeSongsPending = loadHomeSongs();
    try {
      return (await homeSongsPending).slice(0, limit);
    } finally {
      homeSongsPending = null;
    }
  }

  async function loadHomeSongs() {
    var now = Date.now();
    var need = 12;      // 缓存存全量，截断由 homeSongs 按调用方要的数量做
    var out = [];
    try {
      // 1.0.1：换区时不取账号推荐歌曲，改由内容区榜单补位
      var recs = REGION_OVERRIDE ? [] : await recommendationItems();
      out = recs.filter(function (c) { return c.type === 'songs'; }).map(song);
    } catch (e) { out = []; }
    if (out.length < need) {
      try {
        var pub = await browseSongs();
        out = out.concat(pub || []);
      } catch (e2) { /* 公开货架拿不到就用推荐里的那些 */ }
    }
    out = dedupById(out);
    homeSongsCache = { at: now, items: out };
    return out;
  }
  var recCache = null;     // { at, sf, items }
  var recPending = null;
  var REC_TTL_MS = 5 * 60 * 1000;
  // 4.7.5：空结果原来一律不写缓存，于是「推荐位本次为空」这种状态每次刷新都要重跑一遍
  // 索引 + 榜单 + 最多 8 条场景词搜索（真机日志里那三行重复两三次就是这么来的）。
  // 现在空结果也记一笔，只是寿命短：一分钟后再重试，既不空转也不至于长时间空着。
  var REC_EMPTY_TTL_MS = 60 * 1000;

  /** 2.2.8：账号推荐流（/v1/me/recommendations）是「账号所在区」的编辑内容，
   *  接口没法按 storefront 换语言——换区后仍会端出账号区的歌单（国区账号在港区看到
   *  「A-List 国语流行」「2026 年度最热歌曲：中国大陆」）。内容区与账号区不一致时整段不用，
   *  交给本区榜单/编辑货架补位。 */
  async function recsMatchRegion() {
    if (!REGION_OVERRIDE) return true;
    var a = null;
    try { a = await meStorefront(); } catch (e) { a = null; }
    if (!a || !a.id) return true;                // 取不到账号区就不拦，按旧逻辑走
    return String(a.id) === String(REGION_OVERRIDE);
  }

  async function recommendationItems() {
    if (!hasSession()) return [];   // 没登录就别去撞 401，省一次请求和一条 warn
    var sfKey = '';
    try { sfKey = String(sfNowSync() || ''); } catch (eSfk) { sfKey = ''; }
    if (recCache && recCache.sf === sfKey &&
      Date.now() - recCache.at < (recCache.empty ? REC_EMPTY_TTL_MS : REC_TTL_MS)) return recCache.items;
    if (!(await recsMatchRegion())) {
      // 4.7.7：开屏会同时问两三次，这句以前三行一模一样地刷出来（真机日志 03:14:02.754）。
      logOnce('recD', 'AM 推荐：账号区与内容区（' + String(REGION_OVERRIDE) + '）不一致，跳过账号推荐，改由本区榜单补位', 120000);
      recCache = { at: Date.now(), sf: sfKey, items: [], empty: true };
      return [];
    }
    // 4.7.7：等账号区的这一下是异步的，开屏的几个调用会一起挤在这里。
    // 前一个已经算完并写好缓存了，后面的还照旧再跑一遍（日志里「推荐兜底：索引 3ms / 2ms」
    // 两行、用时不一样，就是这么来的）。落缓存后复查一次，接力的人直接拿结果。
    if (recCache && recCache.sf === sfKey &&
      Date.now() - recCache.at < (recCache.empty ? REC_EMPTY_TTL_MS : REC_TTL_MS)) return recCache.items;
    if (recPending) return recPending;   // 并发调用共用同一次请求
    recPending = fetchRecommendationItems(sfKey);
    try {
      return await recPending;
    } finally {
      recPending = null;
    }
  }

  // 网页「新发现 / browse」页的编辑货架（音乐新发现、专属精选推荐等）藏在
  // SSR 的 serialized-server-data 里，是 Apple 编辑的固定货架，跟账号所在区
  // 无关。国区强制店面时用它打头，外区账号也能看到国区的编辑推荐歌单。
  async function cnEditorialPlaylists() {
    var secs;
    try {
      secs = await fetchBrowseSections();
    } catch (e) {
      return [];
    }
    var ids = [];
    var seen = {};
    for (var si = 0; si < secs.length; si++) {
      var items = secs[si].items || [];
      for (var ii = 0; ii < items.length; ii++) {
        var cd = items[ii].contentDescriptor || {};
        if (cd.kind !== 'playlist') continue;
        var sid = cd.identifiers && cd.identifiers.storeAdamID;
        if (!sid) continue;
        sid = String(sid);
        if (seen[sid]) continue;
        seen[sid] = 1;
        ids.push(sid);
        if (ids.length >= 10) break;
      }
      if (ids.length >= 10) break;
    }
    if (!ids.length) return [];
    var json = await api('/v1/catalog/' + (FORCE_STOREFRONT || await storefront()) + '/playlists', {
      query: { ids: ids.join(',') },
    });
    return (json && json.data) || [];
  }

  // 账号推荐流（/v1/me/recommendations）：「音乐新发现」这类 Apple 编辑推荐组
  // 只存在于账号自己的推荐里，目录/榜单接口都拿不到，所以国区版也得留一份。
  async function accountRecommendations() {
    // Keep the request plain: this internal gateway rejects extra/extended
    // query parameters with HTTP 400.
    var json;
    try {
      json = await api('/v1/me/recommendations');
    } catch (e) {
      lgWarn('AM recommendations failed:', e && e.code, e && e.message);
      return [];
    }
    var rows = dataList(json);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var rec = rows[i];
      var rels = rec.relationships || {};
      var keys = ['contents', 'playlists'];
      for (var k = 0; k < keys.length; k++) {
        var rel = rels[keys[k]];
        if (!rel) continue;
        var items = rel.data || [];
        // Stubbed relationship: follow the href to fetch the content.
        if (!items.length && rel.href) {
          try {
            var detail = await api(rel.href);
            items = dataList(detail);
          } catch (e2) { items = []; }
        }
        for (var j = 0; j < items.length; j++) out.push(items[j]);
      }
    }
    // RunLog only exports error/warn; surface an empty feed as a warning so it
    // shows up in the exported log. Normal counts stay at info.
    if (!rows.length) {
      lgWarn('AM recommendations: empty groups response');
    } else if (!out.length) {
      lgWarn('AM recommendations:', rows.length, 'groups but 0 items');
    } else {
      var head = [];
      for (var h = 0; h < out.length && h < 3; h++) {
        var ha = (out[h] && out[h].attributes) || {};
        head.push(ha.name || (out[h] && out[h].id) || '?');
      }
      coda.log.info('AM recommendations:', rows.length, 'groups,', out.length, 'items;', head.join(' / '));
    }
    return out;
  }

  /** 1.4.3：同一张歌单在网页货架和 amp-api 里的 id 形态常常不一样（pl.xxx / 纯数字 / 不同店面的 id），
   *  只比 id 必然漏，所以标题也建一份索引：去空格、去标点、转小写。 */
  function titleKey(t) {
    return String(t || '').replace(/\s+/g, '').replace(/[!-\/:-@\[-`{-~、。，！？：；（）【】《》「」·—…～]/g, '').toLowerCase();
  }
  function sectionItemTitle(it) {
    var tl = (it && it.titleLinks) || [];
    for (var i = 0; i < tl.length; i++) if (tl[i] && tl[i].title) return String(tl[i].title);
    return String((it && it.title) || '');
  }
  function shelfPut(used, id, title) {
    if (!used) return;
    if (id) used.ids[String(id)] = 1;
    var k = titleKey(title);
    if (k) used.titles[k] = 1;
  }
  var shelfIdsCache = { at: 0, sf: '', used: { ids: {}, titles: {} } };
  function sectionItemId(it) {
    var cd = (it && it.contentDescriptor) || {};
    var v = (cd.identifiers && cd.identifiers.storeAdamID) || (it && it.id);
    return v ? String(v) : '';
  }
  async function shelfUsedIds() {
    var sf = '';
    try { sf = await storefront(); } catch (e0) { }
    // 1.6.1：货架没变就直接复用索引（按「货架缓存时间 + 关键词货架时间」认签名），
    // 免得 5 分钟一到又白算一遍 586 条标题。
    var sig = '';
    try {
      sig = (browseCache && browseCache.at || 0) + ':' + (kwSecsCache.at || 0) + ':' + (kwSecsCache.sections || []).length;
    } catch (eS) { sig = ''; }
    if (shelfIdsCache.sf === sf && shelfIdsCache.sig && shelfIdsCache.sig === sig) return shelfIdsCache.used;
    if (shelfIdsCache.sf === sf && Date.now() - shelfIdsCache.at < 5 * 60 * 1000) return shelfIdsCache.used;
    var used = { ids: {}, titles: {} };
    try {
      var secs = await fetchBrowseSections();
      for (var i = 0; i < secs.length; i++) {
        var items = secs[i].items || [];
        for (var j = 0; j < items.length; j++) shelfPut(used, sectionItemId(items[j]), sectionItemTitle(items[j]));
      }
    } catch (e1) { }
    // 关键词货架已经算过就一起避开；还没算过不主动去发那 20 个请求
    try {
      if (kwSecsCache.sf === sf && kwSecsCache.sections.length) {
        for (var a = 0; a < kwSecsCache.sections.length; a++) {
          var kits = kwSecsCache.sections[a].items || [];
          for (var b = 0; b < kits.length; b++) shelfPut(used, sectionItemId(kits[b]), sectionItemTitle(kits[b]));
        }
      }
    } catch (e2) { }
    shelfIdsCache = { at: Date.now(), sf: sf, sig: sig, used: used };
    return used;
  }

  /** 1.4.1 兜底：账号推荐拿不到时（非会员 / 无 CloudLibrary / 接口抽风），
   *  给「推荐歌单」补一批别处没有的歌单——先取本区热门歌单榜，再把已经在下方货架上的剔掉；
   *  剔完太少时，用一组「场景词」搜歌单补足（这些词不在下方货架的关键词表里，不会再撞）。 */
  var TOPUP_KEYWORDS = ['驾车', '派对', '雨天', '通勤', '怀旧', '周末', '咖啡', '睡前', '健身', '专注'];
  /** 1.4.5：榜单候选（40 条）落盘。非会员的「推荐歌单」全靠它，冷启动那 1 秒纯等网络；
   *  现在先用手上这份，后台再换新，推荐位立刻有卡。 */
  var CHART_PERSIST_TTL_MS = 6 * 60 * 60 * 1000;
  var CHART_FRESH_MS = 20 * 60 * 1000;
  var chartRowsCache = { at: 0, sf: '', rows: null };
  var chartPending = null;
  /* 1.5.9：搜索页「排行榜」的卡片也用同一份缓存（内存 10 分钟 + 落盘 6 小时） */
  var chartTopCache = { key: '', at: 0, rows: null };
  var chartTopPending = null;
  function chartTopStorageKey(sf) { return 'am-charts-top:' + SESSION_SLOT + ':' + sf; }
  function chartTopBuild(res, sf) {
    var out = [];
    var seen = {};
    var pushGroup = function (groups, makeRow) {
      var list = [].concat(groups || []);
      for (var i = 0; i < list.length; i++) {
        var g = list[i] || {};
        var row = makeRow(g, g.data || []);
        if (!row || !row.id || seen[row.id]) continue;
        seen[row.id] = 1;
        out.push(row);
      }
    };
    pushGroup(res.playlists, function (g, rows) {
      var r = rows[0];
      if (!r) return null;
      var at = r.attributes || {};
      return {
        id: String(r.id),
        title: regionLabel(sf) + ' · ' + (at.name || g.name || 'Apple Music 榜单'),
        type: 'playlist',
        coverUrl: resolveArtwork(at.artwork),
      };
    });
    pushGroup(res.songs, function (g, rows) {
      if (!rows.length) return null;
      var at2 = rows[0].attributes || {};
      return {
        id: 'chart:' + sf + ':songs',
        title: regionLabel(sf) + ' · ' + (g.name || '热门歌曲排行'),
        type: 'playlist',
        coverUrl: resolveArtwork(at2.artwork),
      };
    });
    return out;
  }
  function chartTopRefresh(sf) {
    if (!sf || chartTopPending) return;
    var key = chartTopStorageKey(sf);
    chartTopPending = api('/v1/catalog/' + sf + '/charts', {
      quiet: true, query: { types: 'playlists,songs', limit: '20' },
    }).then(function (json) {
      var rows = chartTopBuild((json && json.results) || {}, sf);
      if (rows.length) {
        chartTopCache = { key: key, at: Date.now(), rows: rows };
        try { coda.storage.set(key, JSON.stringify({ at: Date.now(), rows: rows })); } catch (e) { }
      }
      return rows;
    }).catch(function () { return null; });
    chartTopPending.then(function () { chartTopPending = null; }, function () { chartTopPending = null; });
  }
  function chartPersistKey() {
    return 'am-chartpl:' + SESSION_SLOT + ':' + (REGION_OVERRIDE || 'auto');
  }
  function chartTrim(list) {
    var out = [];
    for (var i = 0; i < (list || []).length && out.length < 60; i++) {
      var r = list[i];
      if (!r || !r.id) continue;
      var at = r.attributes || {};
      out.push({ id: String(r.id), attributes: { name: at.name || '', curatorName: at.curatorName || '', artwork: at.artwork || undefined } });
    }
    return out;
  }
  function chartSave() {
    try {
      if (!chartRowsCache.rows || !chartRowsCache.rows.length) return;
      coda.storage.set(chartPersistKey(), JSON.stringify({ at: chartRowsCache.at, sf: chartRowsCache.sf, rows: chartTrim(chartRowsCache.rows) }));
    } catch (e) { }
  }
  var chartSavedKey = '';
  function chartLoadSaved(sf) {
    var key = chartPersistKey();
    if (key === chartSavedKey) return;
    chartSavedKey = key;
    try {
      var saved = JSON.parse(coda.storage.get(key, 'null'));
      if (!saved || !saved.rows || !saved.rows.length) return;
      if (Date.now() - (saved.at || 0) > CHART_PERSIST_TTL_MS) return;
      if (saved.sf && sf && saved.sf !== sf) return;
      if (chartRowsCache.rows) return;
      chartRowsCache = { at: saved.at || 0, sf: saved.sf || sf || '', rows: saved.rows };
    } catch (e) { }
  }
  function chartFetch(sf) {
    if (chartPending) return chartPending;
    chartPending = api('/v1/catalog/' + sf + '/charts', {
      query: { types: 'playlists', limit: '40' },
      quiet: true,
    }).then(function (cjson) {
      var groups = (cjson && cjson.results && cjson.results.playlists) || [];
      var rows = [];
      for (var g = 0; g < groups.length; g++) {
        var d = groups[g].data || [];
        for (var i = 0; i < d.length; i++) rows.push(d[i]);
      }
      if (rows.length) {
        chartRowsCache = { at: Date.now(), sf: sf, rows: rows };
        chartSave();
      }
      return rows;
    });
    var p = chartPending;
    chartPending = p.then(function (v) { chartPending = null; return v; }, function (e) { chartPending = null; throw e; });
    return p;
  }

  async function catalogTopPlaylists(limit) {
    var sf = '';
    try { sf = await storefront(); } catch (e0) { }
    if (!sf) return [];
    var want = Math.max(5, Math.min(Number(limit) || 20, 50));
    var used = { ids: {}, titles: {} };
    var tAll = Date.now();
    // 1.6.1：榜单请求和货架索引互不依赖，先把榜单发出去，边建索引边等它。
    // 以前是「索引 744ms 然后榜单 606ms」串着走，白等一整轮。
    var chartEarly = null;
    try {
      chartLoadSaved(sf);
      var rowsFresh = chartRowsCache.rows && chartRowsCache.sf === sf && (Date.now() - chartRowsCache.at < CHART_FRESH_MS);
      if (!rowsFresh) chartEarly = chartFetch(sf).catch(function () { return null; });
    } catch (eCE) { chartEarly = null; }
    try { used = await shelfUsedIds(); } catch (e1) { }
    var tUsed = Date.now() - tAll;
    var out = [];
    var seen = {};
    var push = function (res) {
      if (!res || !res.id) return false;
      var at = res.attributes || {};
      var k = titleKey(at.name || '');
      if (seen[res.id]) return false;
      if (used.ids[res.id]) return false;               // 同一个 Apple id
      if (k && used.titles[k]) return false;            // 同一张歌单，id 形式不同
      seen[res.id] = 1;
      out.push(res);
      return true;
    };
    var shelfHit = function (res) {
      if (!res || !res.id) return false;
      if (used.ids[res.id]) return true;
      var kk = titleKey((res.attributes || {}).name || '');
      return !!(kk && used.titles[kk]);
    };
    var tChart0 = Date.now();
    var chartN = 0;
    var candN = 0;
    var hitN = 0;
    var chartErr = '';
    try {
      var rows0 = [];
      var stale0 = null;
      chartLoadSaved(sf);
      if (chartRowsCache.rows && chartRowsCache.sf === sf) {
        if (Date.now() - chartRowsCache.at < CHART_FRESH_MS) rows0 = chartRowsCache.rows;
        else { stale0 = chartRowsCache.rows; rows0 = stale0; }
      }
      if (!rows0.length && chartEarly) {
        var early = await chartEarly;
        if (early && early.length) rows0 = early;
      }
      if (!rows0.length) rows0 = await chartFetch(sf);
      for (var i = 0; i < rows0.length; i++) {
        candN++;
        if (shelfHit(rows0[i])) { hitN++; continue; }
        if (push(rows0[i]) && ++chartN >= want) break;
      }
      if (stale0) chartFetch(sf).catch(function () { });   // 有旧的先给旧的，后台换新
    } catch (e) {
      chartErr = (e && e.message) || '';
      lgWarn('AM 推荐兜底：榜单歌单失败 ' + chartErr);
    }
    var tChart = Date.now() - tChart0;
    var kwN = 0;
    var tKw = 0;
    if (out.length < 8) {
      var tKw0 = Date.now();
      var kwGot = await mapLimit(TOPUP_KEYWORDS, 8, function (kw) {
        return api('/v1/catalog/' + sf + '/search', {
          quiet: true, timeout: 5000,
          query: { types: 'playlists', term: kw, limit: '10' },
        }).then(function (j) {
          return ((((j || {}).results || {}).playlists) || {}).data || [];
        }).catch(function () { return []; });
      });
      for (var k = 0; k < kwGot.length; k++) {
        var krows = kwGot[k] || [];
        for (var m = 0; m < krows.length && out.length < want; m++) if (push(krows[m])) kwN++;
      }
    }
    else { tKw = Date.now() - (tKw0 || Date.now()); }
    if (out.length) {
      try { logOnce('recT', 'AM 推荐兜底：索引 ' + tUsed + 'ms · 榜单 ' + tChart + 'ms · 场景词 ' + tKw + 'ms · 总计 ' + (Date.now() - tAll) + 'ms', 120000); } catch (e9) { }
      logOnce('recN', 'AM 推荐兜底：用「' + sf + '」出 ' + out.length + ' 张（榜单 ' + chartN + ' · 场景词 ' + kwN +
        ' · 榜单候选 ' + candN + ' 张里 ' + hitN + ' 张与下方货架重样，货架共 ' +
        (Object.keys(used.ids || {}).length + Object.keys(used.titles || {}).length) + ' 条索引）', 120000);
    } else {
      logOnce('recE', chartErr
        ? 'AM 推荐兜底：榜单取不到（' + chartErr + '），推荐位本次为空'
        : 'AM 推荐兜底：本区没有可用的独立歌单（下方货架已占满）', 120000);
    }
    return out;
  }

  async function fetchRecommendationItems(sfGiven) {
    // 4.7.5：店面只在这一处定一次。以前两次写缓存各自现取 sfNowSync()——启动阶段
    // 第一次取到空串、写进去的是 'cn'，下一次算出来是 'cn' 就对不上，整段又跑一遍。
    var sfPick = String(sfGiven || '');
    if (!sfPick) { try { sfPick = String(sfNowSync() || ''); } catch (eSfP) { sfPick = ''; } }
    // 国区特供：内容以国区为主，但账号推荐流不能整段丢——
    // 「音乐新发现」是账号维度的 Apple 编辑推荐组，只换成榜单它就没了。
    if (FORCE_STOREFRONT) {
      var picks = [];
      var seenPick = {};
      // 1) 账号推荐打头（最多 8 张）
      try {
        var acct = await accountRecommendations();
        var headN = 0;
        for (var ai = 0; ai < acct.length && headN < 8; ai++) {
          var ait = acct[ai];
          if (!ait || !ait.id || seenPick[ait.id]) continue;
          seenPick[ait.id] = 1;
          picks.push(ait);
          headN++;
        }
        if (headN) coda.log.info('AM cn account head:', headN, 'items');
      } catch (ea) {
        lgWarn('AM cn account rec failed:', ea && ea.code, ea && ea.message);
      }
      // 2) 国区编辑货架（专属精选推荐）
      try {
        var edit = await cnEditorialPlaylists();
        for (var ei = 0; ei < edit.length; ei++) {
          var eit = edit[ei];
          if (!eit || !eit.id || seenPick[eit.id]) continue;
          seenPick[eit.id] = 1;
          picks.push(eit);
        }
        if (edit.length) coda.log.info('AM cn editorial:', edit.length, 'playlists');
      } catch (e0) {
        lgWarn('AM cn editorial failed:', e0 && e0.code, e0 && e0.message);
      }
      // 3) 国区榜单补齐
      try {
        var cjson = await api('/v1/catalog/' + FORCE_STOREFRONT + '/charts', {
          query: { types: 'playlists', limit: '20' },
        });
        var groups = (cjson && cjson.results && cjson.results.playlists) || [];
        for (var gi = 0; gi < groups.length; gi++) {
          var rowsG = groups[gi].data || [];
          for (var di = 0; di < rowsG.length; di++) {
            var it = rowsG[di];
            if (!it || !it.id || seenPick[it.id]) continue;
            seenPick[it.id] = 1;
            picks.push(it);
          }
        }
        coda.log.info('AM cn charts:', groups.length, 'groups, total', picks.length, 'picks');
      } catch (e) {
        lgWarn('AM cn charts failed:', e && e.code, e && e.message);
      }
      if (picks.length) {
        recCache = { at: Date.now(), sf: sfPick, items: picks };
        return picks;
      }
      lgWarn('AM cn: no picks at all, falling back to account recommendations');
    }
    var out = await accountRecommendations();
    // 1.4.1：非会员 / 换区账号常常一条推荐都拿不到（40015 没资料库权限），
    // 原来这里就返回空数组，探索页的「推荐歌单」永远「暂无歌单」。补榜单顶上。
    var plCount = 0;
    for (var c0 = 0; c0 < out.length; c0++) if (out[c0] && out[c0].type === 'playlists') plCount++;
    if (plCount < 6) {
      var fill = await catalogTopPlaylists(20);
      if (fill.length) {
        var seenF = {};
        for (var c1 = 0; c1 < out.length; c1++) if (out[c1] && out[c1].id) seenF[out[c1].id] = 1;
        for (var f = 0; f < fill.length; f++) {
          if (seenF[fill[f].id]) continue;
          out.push(fill[f]);
        }
      }
    }
    recCache = out.length
      ? { at: Date.now(), sf: sfPick, items: out }
      : { at: Date.now(), sf: sfPick, items: out, empty: true };

    return out;
  }

  // ---- browse / editorial shelves ------------------------------------------
  // The web browse page embeds its editorial shelves (A-List, charts, new
  // releases, etc.) in the SSR `serialized-server-data` JSON. The personalized
  // `/v1/me/recommendations` feed only carries the account's own groups, so
  // those editorial shelves are a separate source we read from the HTML.

  var browseCache = null;      // { at, sections }
  var BROWSE_TTL_MS = 30 * 60 * 1000;

  // 榜单预览缓存：来回点榜单时不用每次都重新拉 50 条
  var previewCache = {};
  var PREVIEW_TTL_MS = 10 * 60 * 1000;
  // 5.0.2：榜单预览也落盘。以前只在内存里留 10 分钟，于是每次冷启动进探索页，
  // 「排行榜」第一张卡都要现拉一次带 tracks 的歌单详情（蜂窝网 2~5 秒），
  // 用户看到的就是一直转圈的「正在加载榜单」。
  var PREVIEW_PERSIST_MS = 12 * 60 * 60 * 1000;
  function previewPersistKey(id) { return 'am-tpv:' + SESSION_SLOT + ':' + String(id || ''); }
  function previewSavedLoad(id) {
    try {
      var raw = coda.storage.get(previewPersistKey(id), 'null');
      var saved = raw ? JSON.parse(raw) : null;
      if (!saved || !saved.rows || !saved.rows.length) return null;
      if (Date.now() - (saved.at || 0) > PREVIEW_PERSIST_MS) return null;
      return saved;
    } catch (e) { return null; }
  }
  function cachePreview(id, rows) {
    previewCache[id] = { at: Date.now(), rows: rows };
    return rows;
  }
  function cachePreviewSaved(id, rows) {
    cachePreview(id, rows);
    try {
      if (rows && rows.length) coda.storage.set(previewPersistKey(id), JSON.stringify({ at: Date.now(), rows: rows }));
    } catch (e) { }
    return rows;
  }
  /** 榜单卡预览：同一条 id 只跑一次网络，前台等、后台预热共用一个在途表 */
  var previewInflight = {};
  async function fetchPreviewRows(id, asBack) {
    if (previewInflight[id]) return previewInflight[id];
    var sf = await storefront();
    var p = (async function () {
      if (id.indexOf('chart:') === 0) {
        var parts = id.split(':');
        var kind = 'songs';
        if (parts.length >= 3) {
          if (REGION_CODES[parts[1]]) sf = parts[1];
          kind = parts[2] || 'songs';
        } else {
          kind = parts[1] || 'songs';
        }
        var json = await api('/v1/catalog/' + sf + '/charts', {
          query: { types: kind, limit: '20' },
        });
        var group = ((json.results || {})[kind] || [])[0];
        var rows = (group && group.data) || [];
        return cachePreviewSaved(id, rows.slice(0, 20).map(function (x) { return { song: song(x) }; }));
      }
      // limit[tracks]=12：只要第一屏，127KB 的整张歌单没必要拉（实测 241ms → 232ms 但少 9 倍流量，
      // 蜂窝网上省的是真金白银的等）
      var detail = await api('/v1/catalog/' + sf + '/playlists/' + id, {
        query: { include: 'tracks', 'limit[tracks]': '12' },
        back: asBack ? true : undefined,      // 预热带走后台车道，别挤用户正在等的请求
      });
      var rel = detail.data && detail.data[0] && detail.data[0].relationships;
      var tracks = (rel && rel.tracks && rel.tracks.data) || [];
      // 5.0.6：榜单/歌单卡的预览行以前完全没套国区名（探索页第一屏那些卡就是繁体/外区写法）。
      // 先把已学到的名字同步套上（零请求），没学到的丢后台补，下次进来卡面就是国区写法。
      try { zhApplyRowNames(tracks); } catch (eZp) { }
      var mapped = tracks.slice(0, 12).map(function (x) { return { song: song(x) }; });
      try { zhFillBackfill(zhMissIsrcs(tracks)); } catch (eZb) { }
      return cachePreviewSaved(id, mapped);
    })();
    previewInflight[id] = p;
    try { return await p; } finally { try { delete previewInflight[id]; } catch (e) { } }
  }
  /** 榜单拿到就把前 4 张卡的预览在后台先拉好，用户点进探索页不用等转圈 */
  var previewWarmPending = null;
  function warmToplistPreviews(rows) {
    if (previewWarmPending) return;
    var list = (rows || []).slice(0, 4).map(function (r) { return r && r.id; }).filter(Boolean);
    if (!list.length) return;
    var miss = list.filter(function (id) {
      var c = previewCache[id];
      if (c && Date.now() - c.at < PREVIEW_TTL_MS) return false;
      // 5.0.2：内存没有但落盘有的，直接灌回内存，别为了预热再打一次网络
      var sv = previewSavedLoad(id);
      if (sv && sv.rows && sv.rows.length) { previewCache[id] = { at: sv.at || 0, rows: sv.rows }; return false; }
      return true;
    });
    if (!miss.length) return;
    // 5.0.6：以前 4 张卡串行预热，冷启动进探索页要排在后面等 4 跳；现在一并发出去。
    previewWarmPending = Promise.all(miss.map(function (pid) {
      return fetchPreviewRows(pid, true).catch(function () { return null; });
    }));
    previewWarmPending.then(function () { previewWarmPending = null; },
      function () { previewWarmPending = null; });
  }

  // 首页、探索页、货架列表会同时来要编辑货架，每次都是抓一遍 music.apple.com 的
  // 整页 HTML 再解 SSR（几 MB、12 秒超时）。并发时共用同一次抓取，别一个页面开三次。
  var browsePending = null;

  // 1.3.9：货架落盘。以前每次冷启动都要现抓一遍（榜单 + 20 个关键词，蜂窝网要 7~9 秒），
  // 探索页就一直转圈。现在上次的货架存在本地，进来先画旧货架，后台再换新。
  var BROWSE_PERSIST_TTL_MS = 12 * 60 * 60 * 1000;
  var browseSavedKey = '';
  function browsePersistKey() {
    return 'am-browse:' + SESSION_SLOT + ':' + (REGION_OVERRIDE || 'auto');
  }
  function browseTrimItem(it) {
    if (!it) return null;
    var cd = it.contentDescriptor || {};
    var out = {
      contentDescriptor: {
        kind: cd.kind || '',
        identifiers: { storeAdamID: String((cd.identifiers && cd.identifiers.storeAdamID) || it.id || '') },
      },
      artwork: it.artwork || undefined,
    };
    if (cd.duration) out.contentDescriptor.duration = cd.duration;
    if (it.duration) out.duration = it.duration;
    if (it.title) out.title = String(it.title);
    if (it.titleLinks && it.titleLinks[0]) out.titleLinks = [{ title: String(it.titleLinks[0].title || '') }];
    if (it.subtitleLinks && it.subtitleLinks[0]) out.subtitleLinks = [{ title: String(it.subtitleLinks[0].title || '') }];
    return out.contentDescriptor.identifiers.storeAdamID ? out : null;
  }
  function browseTrimSections(sections) {
    var rage = rageOn();
    var out = [];
    for (var i = 0; i < (sections || []).length && out.length < (rage ? 40 : 26); i++) {
      var sec = sections[i] || {};
      var rows = sec.items || [];
      var items = [];
      for (var j = 0; j < rows.length && items.length < (rage ? 40 : 12); j++) {
        var t = browseTrimItem(rows[j]);
        if (t) items.push(t);
      }
      if (!items.length) continue;
      var title = (sec.header && sec.header.item && sec.header.item.titleLink && sec.header.item.titleLink.title) ||
        (sec.header && sec.header.title) || (sec.title || '');
      out.push({ header: { item: { titleLink: { title: String(title) } } }, items: items });
    }
    return out;
  }
  function browseSave() {
    try {
      if (!browseCache || !browseCache.sections || !browseCache.sections.length) return;
      coda.storage.set(browsePersistKey(), JSON.stringify({
        at: browseCache.at || Date.now(),
        sf: browseCache.sf || '',
        sections: browseTrimSections(browseCache.sections),
      }));
    } catch (e) { }
  }
  function browseSfTag() { try { return String(sfNowSync() || ''); } catch (e) { return ''; } }
  /** 2.2.6：货架写盘前先核「这份数据是给哪个区的、换区了没有」。
   *  以前 browseCache 只有一个 {at, sections}，港区的请求在切回国区之后才回来，
   *  会把港区货架按国区的键写进盘里——国区分类行里就冒出「A-List：廣東歌」这种。 */
  function browseCommit(sections, sfLoad, ep) {
    if (ep != null && ep !== regionEpoch) return false;
    var cur = browseSfTag();
    var from = String(sfLoad || '');
    if (from && cur && from !== cur) return false;
    // 2.3.3：榜单先出的那一份常常只有 3 条，后面关键词补到 20 多条。中途用它替换掉
    // 完整的旧货架，探索页的 cat-N 分行就会指向不存在的位置，整行变成「暂无歌单」。
    // 同一区服里，条数更少的一份不许盖掉条数更多的那份。
    var prev = (browseCache && browseCache.sections && browseSfTag() === String(cur || from)) ? browseCache.sections : null;
    if (prev && prev.length > (sections || []).length) {
      browseCache = { at: Date.now(), sf: cur || from, sections: prev };
      browseSave();
      return true;
    }
    browseCache = { at: Date.now(), sf: cur || from, sections: sections };
    browseSave();
    return true;
  }
  function browseLoadSaved() {
    var key = browsePersistKey();
    if (key === browseSavedKey) return;
    browseSavedKey = key;
    try {
      var saved = JSON.parse(coda.storage.get(key, 'null'));
      if (!saved || !saved.sections || !saved.sections.length) return;
      if (Date.now() - (saved.at || 0) > BROWSE_PERSIST_TTL_MS) return;
      // 盘上那份如果标了别的区服，直接删掉（旧版本写下的没有 sf，按当前区认）
      var cur = browseSfTag();
      if (saved.sf && cur && String(saved.sf) !== cur) { try { coda.storage.remove(key); } catch (eRm) { } return; }
      if (browseCache && browseCache.at) return;   // 内存里已有更新的就别覆盖
      browseCache = { at: 0, sf: saved.sf || cur, sections: saved.sections };   // at=0：算过期，下面会顺手刷新
    } catch (e) { /* 存坏了就当没有 */ }
  }

  async function fetchBrowseSections() {
    browseLoadSaved();
    var curSf = browseSfTag();
    var have = browseCache && browseCache.sections && browseCache.sections.length &&
      (!browseCache.sf || !curSf || browseCache.sf === curSf);
    if (have && Date.now() - browseCache.at < BROWSE_TTL_MS) return browseCache.sections;
    var stale = have ? browseCache.sections : null;
    if (browsePending) return stale || browsePending;
    browsePending = (async function () {
      try {
        return await loadBrowseSections();
      } finally {
        browsePending = null;
      }
    })();
    // 有旧货架就先给旧的：探索页立刻有内容，新货架在后台换了下次直接用
    if (stale) {
      browsePending.catch(function () { });
      try { lgWarn('AM 货架：先用上次落盘的 ' + stale.length + ' 条，后台换新'); } catch (e) { }
      return stale;
    }
    return await browsePending;
  }

  /**
   * 1.0.1：用内容区榜单拼出「编辑货架」。
   * 为什么不用网页：music.apple.com/{区}/browse 的 SSR 数据是按出口 IP 锁的——
   * 从大陆出口请求 /jp/browse，返回的 intent.storefront 还是 cn，条目全是国语歌单。
   * 只有走 amp-api 的 /v1/catalog/{区}/charts 才真正按区返回。
   */
  async function regionChartSections() {
    var sf = await storefront();
    // 5.0.9：探索货架这一发原来把 playlists/songs/albums 三类 20 条的全量属性都要回来
    // （含 previews/editorialNotes/playParams），真机蜂窝上换区要 800~1000ms。
    // 这段只用来画卡片（名字/艺人/封面/时长），字段收窄一半以上体积，卡片内容不变。
    var json = await api('/v1/catalog/' + sf + '/charts', {
      query: {
        types: 'playlists,songs,albums', limit: '20',
        'fields[playlists]': 'name,artwork,artistName,curatorName',
        'fields[songs]': 'name,artistName,artwork,durationInMillis',
        'fields[albums]': 'name,artistName,artwork',
      },
    });
    var res = (json && json.results) || {};
    var out = [];
    var sec = function (name, items) {
      if (!items.length) return;
      out.push({ header: { item: { titleLink: { title: name } } }, items: items });
    };
    var sgItem = function (r) {
      var at = r.attributes || {};
      return {
        contentDescriptor: { kind: 'song', identifiers: { storeAdamID: String(r.id) }, duration: at.durationInMillis },
        title: at.name || '',
        subtitleLinks: at.artistName ? [{ title: at.artistName }] : undefined,
        artwork: at.artwork,
      };
    };
    var abItem = function (r) {
      var at = r.attributes || {};
      return {
        contentDescriptor: { kind: 'album', identifiers: { storeAdamID: String(r.id) } },
        titleLinks: [{ title: at.name || '' }],
        subtitleLinks: at.artistName ? [{ title: at.artistName }] : undefined,
        artwork: at.artwork,
      };
    };
    var walk = function (groups, make) {
      [].concat(groups || []).forEach(function (g) {
        var rows = (g && g.data) || [];
        if (!rows.length) return;
        sec(g.name || (g.chart || '榜单'), rows.map(make));
      });
    };
    walk(res.playlists, playlistCard);
    walk(res.albums, abItem);
    walk(res.songs, sgItem);
    return out;
  }

  /**
   * 1.3.8：按曲风扒 Apple 的编辑歌单。
   * 换区之后货架只有 /charts 那几组（热门歌单/热门歌曲/热门专辑），
   * 「能听的歌单」一下子少一大截。这里再按 top-level 曲风逐个取
   * /charts?types=playlists&genre=<id>，每个曲风一条货架，
   * 一次能多出上百张编辑歌单。
   */
  /** 限定并发跑一批任务：既不当 20 个请求一巴掌拍过去（容易被限流），也不一个个串 */
  async function mapLimit(items, limit, fn) {
    var out = new Array(items.length);
    var idx = 0;
    var workers = [];
    var n = Math.max(1, Math.min(limit, items.length));
    for (var w = 0; w < n; w++) {
      workers.push((async function () {
        while (idx < items.length) {
          var i = idx++;
          out[i] = await fn(items[i], i);
        }
      })());
    }
    await Promise.all(workers);
    return out;
  }

  var genreSecsCache = { at: 0, sf: '', sections: [] };
  var GENRE_SECS_TTL_MS = 30 * 60 * 1000;

  async function genrePlaylistSections() {
    var sf = await storefront();
    if (genreSecsCache.sections.length && genreSecsCache.sf === sf &&
      Date.now() - genreSecsCache.at < GENRE_SECS_TTL_MS) return genreSecsCache.sections;
    var picked = [];
    try {
      var gj = await api('/v1/catalog/' + sf + '/genres', { query: { limit: '40' }, timeout: 9000 });
      var rows = dataList(gj) || [];
      for (var i = 0; i < rows.length && picked.length < 16; i++) {
        var r = rows[i] || {};
        var nm = (r.attributes && r.attributes.name) || '';
        if (!r.id || !nm) continue;
        picked.push({ id: String(r.id), name: String(nm) });
      }
    } catch (e) { picked = []; }
    if (!picked.length) return [];

    var one = function (g) {
      return api('/v1/catalog/' + sf + '/charts', {
        quiet: true, timeout: 9000,
        query: { types: 'playlists', limit: '15', genre: g.id },
      }).then(function (j) {
        var groups = (((j || {}).results || {}).playlists) || [];
        var data = [];
        for (var k = 0; k < groups.length; k++) data = data.concat((groups[k] && groups[k].data) || []);
        if (!data.length) return null;
        return { header: { item: { titleLink: { title: g.name + ' · 热门歌单' } } }, items: data.map(playlistCard) };
      }).catch(function () { return null; });
    };
    // 四个一组发，别一次 16 个请求把苹果问急（回 429 整页就空了）
    var got = await mapLimit(picked, 6, one);
    var out = [];
    for (var q = 0; q < got.length; q++) if (got[q]) out.push(got[q]);
    if (out.length) {
      genreSecsCache = { at: Date.now(), sf: sf, sections: out };
      try { lgWarn('AM 货架：按曲风追加 ' + out.length + '/' + picked.length + ' 条歌单货架（' + sf + '）'); } catch (e) { }
    } else {
      try { lgWarn('AM 货架：曲风歌单一条也没取到（' + picked.length + ' 个曲风都空）'); } catch (e) { }
    }
    return out;
  }

  /**
   * 1.3.8：关键词歌单货架。
   * /charts?genre= 在部分店面只回一两条，靠它凑不齐量；搜索接口是稳的，
   * 就按一批常用关键词各搜一次歌单（K-Pop、粤语、爵士…），每个词一条货架。
   */
  var kwSecsCache = { at: 0, sf: '', sections: [] };
  var KW_SECS_TTL_MS = 30 * 60 * 1000;
  // 1.4.5：这批货架是 20 个搜索请求，冷启动要 2.6 秒（蜂窝网更久），但它一天都不怎么变。
  // 落盘后启动先画旧货架，后台再换新：探索页第一个分类不用等网络。
  var KW_PERSIST_TTL_MS = 12 * 60 * 60 * 1000;
  function kwPersistKey() {
    return 'am-kwsecs:' + SESSION_SLOT + ':' + (REGION_OVERRIDE || 'auto');
  }
  function kwTrimSections(sections) {
    var rage = rageOn();
    var out = [];
    for (var i = 0; i < (sections || []).length && out.length < (rage ? 40 : 22); i++) {
      var sec = sections[i] || {};
      var rows = sec.items || [];
      var items = [];
      for (var j = 0; j < rows.length && items.length < (rage ? 40 : 12); j++) {
        var t = browseTrimItem(rows[j]);
        if (t) items.push(t);
      }
      if (!items.length) continue;
      var title = (sec.header && sec.header.item && sec.header.item.titleLink && sec.header.item.titleLink.title) || '';
      out.push({ header: { item: { titleLink: { title: String(title) } } }, items: items });
    }
    return out;
  }
  function kwSave(sf) {
    try {
      var secs = kwTrimSections(kwSecsCache.sections);
      if (!secs.length) return;
      coda.storage.set(kwPersistKey(), JSON.stringify({ at: kwSecsCache.at || Date.now(), sf: sf || kwSecsCache.sf, sections: secs }));
    } catch (e) { }
  }
  var kwSavedKey = '';
  function kwLoadSaved(sf) {
    var key = kwPersistKey();
    if (key === kwSavedKey) return;
    kwSavedKey = key;
    try {
      var saved = JSON.parse(coda.storage.get(key, 'null'));
      if (!saved || !saved.sections || !saved.sections.length) return;
      if (Date.now() - (saved.at || 0) > KW_PERSIST_TTL_MS) return;
      if (saved.sf && sf && saved.sf !== sf) return;      // 换区了就是另一批货架
      if (kwSecsCache.sections.length) return;            // 内存里已有更新的
      kwSecsCache = { at: saved.at || 0, sf: saved.sf || sf || '', sections: saved.sections };
    } catch (e) { /* 存坏了当没有 */ }
  }
  // 2.3.4：行标题、搜索词也跟着内容区走语言（港/台区用繁體）。以前港区页面上顶着简体
  // 「粤语 · 歌单」「推荐歌单」，看着就像没换干净——内容换了、字没换。
  var HANT_WORDS = {
    '推荐歌单': '推薦歌單', '更多精选': '更多精選', '歌单': '歌單',
    '粤语': '粵語', '国语': '國語', '华语流行': '華語流行', '韩国': '韓國', '动漫': '動漫',
    '摇滚': '搖滾', '电子': '電子', '民谣': '民謠', '钢琴': '鋼琴', '学习': '學習', '圣诞': '聖誕',
  };
  function isHantSf(sf) { return /^(hk|tw|mo)$/i.test(String(sf || '')); }
  function hantWord(w) { return HANT_WORDS[String(w || '')] || String(w || ''); }

  var PLAYLIST_KEYWORDS = ['K-Pop', 'J-Pop', '粤语', '国语', '华语流行', '日本', '韩国', '动漫',
    '摇滚', '爵士', '古典', '电子', '嘻哈', 'R&B', '民谣', '钢琴', '健身', '学习', '睡眠', '圣诞'];

  // 1.6.1：原来并发 12，20 个词要两轮往返，冷启动实测 2.4 秒。
  // 提到 20（一次全发）并把单请求 limit 收到 10（探索页每行最多 12 条，够用），
  // 冷启动从两轮变一轮，网络包也小一圈。
  var KW_CONCURRENCY = 20;
  var kwPending = null;

  /** 「歌单」卡片（浏览货架 / 曲风货架 / 关键词货架三处共用同一形状） */
  function playlistCard(r) {
    var at = (r && r.attributes) || {};
    return {
      contentDescriptor: { kind: 'playlist', identifiers: { storeAdamID: String(r.id) } },
      titleLinks: [{ title: at.name || '' }],
      subtitleLinks: at.curatorName ? [{ title: at.curatorName }] : undefined,
      artwork: at.artwork,
    };
  }

  /** 搜索页三种入口（专辑/艺人/歌单）共用同一套前置：本地命令词、空词、区名前缀 */
  function searchEntry(keyword, limit, offset) {
    if (localStatsTake(keyword)) return null;
    if (isCmdOnlyQuery(keyword)) return null;
    var kw = regionTakePrefix(keyword);
    if (!String(kw || '').trim()) return null;
    return { keyword: kw, limit: numOr(limit, 25), offset: numOr(offset, 0) };
  }

  /** 真去搜：20 个词一次全发（等网络不是等算力，分批只会把往返叠起来）。 */
  function kwSearchAll(sf) {
    if (kwPending) return kwPending;          // 首页/探索页同时来要，共用一次
    var one = function (kw) {
      return api('/v1/catalog/' + sf + '/search', {
        quiet: true, timeout: 3200, back: true,     // 3.0.0：后台车道；5.0.2：5s→3.2s，慢的那个词不再拖住整排货架
        query: { types: 'playlists', term: isHantSf(sf) ? hantWord(kw) : kw, limit: '10' },
      }).then(function (j) {
        var rows = ((((j || {}).results || {}).playlists) || {}).data || [];
        if (!rows.length) return null;
        var kwShow = isHantSf(sf) ? hantWord(kw) : kw;
        return { header: { item: { titleLink: { title: kwShow + (isHantSf(sf) ? ' · 歌單' : ' · 歌单') } } }, items: rows.map(playlistCard) };
      }).catch(function () { return null; });
    };
    var started = Date.now();
    kwPending = mapLimit(PLAYLIST_KEYWORDS, KW_CONCURRENCY, one).then(function (got) {
      var out = [];
      for (var q = 0; q < got.length; q++) if (got[q]) out.push(got[q]);
      if (out.length) {
        kwSecsCache = { at: Date.now(), sf: sf, sections: out };
        kwSave(sf);
        try { lgWarn('AM 货架：关键词搜索用时 ' + (Date.now() - started) + 'ms'); } catch (e0) { }
        try { lgWarn('AM 货架：按关键词追加 ' + out.length + '/' + PLAYLIST_KEYWORDS.length + ' 条歌单货架（' + sf + '）'); } catch (e) { }
      }
      return out;
    });
    var p = kwPending;
    kwPending = p.then(function (v) { kwPending = null; return v; }, function (e) { kwPending = null; throw e; });
    return p;
  }

  /** 先给上次落盘的（毫秒级），后台再换新；换新完成会喊一次 changed() 让宿主重取。 */
  async function keywordPlaylistSections() {
    var sf = await storefront();
    kwLoadSaved(sf);
    var have = kwSecsCache.sections.length && kwSecsCache.sf === sf;
    if (have && Date.now() - kwSecsCache.at < KW_SECS_TTL_MS) return kwSecsCache.sections;
    if (have) {
      // 有旧的就先返回，别让探索页等网络
      // 5.6.2：别一启动就换新。这 20 个词是一次性全发的搜索，冷启动那几秒
      //   探索 29 行 + 资料库 + 喜欢 + 封面名锁已经在一起抢账号配额，再叠 20 个搜索
      //   必然吃 429 —— 真机日志 17:45:03「AM 限流 429」正是开机 30 秒内。
      //   限流一开，用户紧接着敲的搜索全被本地冷却挡回去，只能拿上次的旧结果，
      //   表现就是「搜出来的歌特别少」。挪到开机 18 秒后，让用户的首屏搜索先走。
      shelfArmRefresh(sf);
      return kwSecsCache.sections;
    }
    return await kwSearchAll(sf);
  }

  /** 5.6.2：关键词货架的后台换新排到开机 18 秒后；一次会话只排一次。 */
  var shelfRefreshAt = 0;
  function shelfArmRefresh(sf) {
    if (shelfRefreshAt && Date.now() - shelfRefreshAt < 10 * 60 * 1000) return;
    shelfRefreshAt = Date.now();
    if (typeof setTimeout !== 'function') return;
    setTimeout(function () {
      kwSearchAll(sf).then(function (rows) {
        if (rows && rows.length && pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e) { } }
      }).catch(function () { });
    }, 18000);
  }

  /** 1.6.1：关键词货架晚到时就地并进货架缓存，并喊宿主重取一次（探索页补行）。 */
  function kwMergeIntoBrowse(kwSecs) {
    if (!kwSecs || !kwSecs.length || !browseCache || !browseCache.sections || !browseCache.sections.length) return 0;
    var titleOf = function (sec) {
      return (sec && sec.header && sec.header.item && sec.header.item.titleLink && sec.header.item.titleLink.title) || '';
    };
    var have = {};
    for (var i = 0; i < browseCache.sections.length; i++) {
      var t = titleOf(browseCache.sections[i]);
      if (t) have[t] = 1;
    }
    var added = 0;
    for (var j = 0; j < kwSecs.length; j++) {
      var tt = titleOf(kwSecs[j]);
      if (tt && have[tt]) continue;
      if (tt) have[tt] = 1;
      browseCache.sections.push(kwSecs[j]);
      added++;
    }
    if (!added) return 0;
    // 2.2.6：补进来的这几行属于哪个区，就给那份缓存；换过区就不再往上贴
    if (browseCache && browseCache.sf && kwSecsCache.sf && browseCache.sf !== kwSecsCache.sf) return 0;
    browseCache = { at: Date.now(), sf: browseCache.sf || kwSecsCache.sf || browseSfTag(), sections: browseCache.sections };
    browseSave();
    try { lgWarn('AM 货架：关键词货架后台补 ' + added + ' 行（探索页自动刷新）'); } catch (e) { }
    if (pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e2) { } }
    return added;
  }

  async function loadBrowseSections() {
    var sf = await storefront();
    var ep0 = regionEpoch;      // 2.2.6：这批货架属于哪个区、什么时候发的
    if (REGION_OVERRIDE) {
      var t0 = Date.now();
      // 手上有本区关键词货架（内存或落盘）才值得一起等；没有就走「榜单先出、关键词后台补」
      // 关键：先把落盘的关键词货架读回内存，再判断「手上有没有」。
      // 以前没读就判断，冷启动永远算「没有」，于是每次只存下 3 段榜单、
      // 关键词货架明明落盘了却要等后台再补一遍。旧的也认（下面会后台刷新）。
      try { kwLoadSaved(sf); } catch (eKW) { }
      var kwHot = !!(kwSecsCache.sections.length && kwSecsCache.sf === sf);
      try {
        if (kwHot) {
          // 1.3.9：榜单和关键词货架同时发（以前是一前一后，白等一整轮）
          var pair = await Promise.all([
            regionChartSections(),
            keywordPlaylistSections().catch(function () { return []; }),
          ]);
          var regSecs = pair[0];
          var kwSecs = pair[1] || [];
          if (regSecs.length) {
            // 曲风榜（/charts?genre=）实测 16 个曲风只回 1 条，还要多发 16 个请求，
            // 所以只在关键词几乎没货时当兜底用，不再每次都问。
            var moreSecs = kwSecs.length >= 3 ? [] : await genrePlaylistSections().catch(function () { return []; });
            var allSecs = regSecs.concat(moreSecs, kwSecs);
            browseCommit(allSecs, sf, ep0);
            try { lgWarn('AM 货架：换区货架 ' + allSecs.length + ' 条，用时 ' + (Date.now() - t0) + 'ms'); } catch (e9) { }
            return allSecs;
          }
        } else {
          // 1.6.1：换区/清缓存后的冷启动，以前要等 20 个关键词搜索（真机 1.2–2.4 秒）才出首屏。
          // 现在只等一次榜单请求先出内容，关键词货架在后台补，到位再 changed() 让探索页长出行。
          var kwTask = keywordPlaylistSections().then(function (kw) {
            kw = kw || [];
            if (kw.length < 3) {
              return genrePlaylistSections().catch(function () { return []; }).then(function (gs) {
                kwMergeIntoBrowse(kw);
                kwMergeIntoBrowse(gs || []);
                return kw;
              });
            }
            kwMergeIntoBrowse(kw);
            return kw;
          }).catch(function () { return []; });
          var regFirst = await regionChartSections();
          if (regFirst.length) {
            browseCommit(regFirst, sf, ep0);
            try { lgWarn('AM 货架：换区货架 ' + regFirst.length + ' 条，用时 ' + (Date.now() - t0) + 'ms（榜单先出，关键词后台补）'); } catch (e9) { }
            return regFirst;
          }
          // 榜单也空 → 只能等关键词
          var kwOnly = await kwTask;
          var fallbackSecs = kwOnly.length ? kwOnly : await genrePlaylistSections().catch(function () { return []; });
          if (fallbackSecs.length) {
            browseCommit(fallbackSecs, sf, ep0);
            try { lgWarn('AM 货架：换区货架 ' + fallbackSecs.length + ' 条，用时 ' + (Date.now() - t0) + 'ms（仅关键词）'); } catch (e9) { }
            return fallbackSecs;
          }
        }
      } catch (e) {
        lgWarn('AM 换区货架失败，回退网页 browse：' + (e && e.message));
      }
    }
    var candidates = [HOME + sf + '/browse', HOME + 'browse'];
    var sections = [];
    var tWeb = Date.now();
    // 关键词货架和网页抓取互不依赖，先发出去，边抓 HTML 边等它
    var kwTask = keywordPlaylistSections().catch(function () { return []; });
    for (var i = 0; i < candidates.length; i++) {
      try {
        var res = await coda.net.fetch(candidates[i], { timeout: 12000 });
        var html = await res.text();
        var m = /<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/.exec(html);
        coda.log.info('AM browse ' + candidates[i] + ' status=' + (res && res.status) + ' html=' + html.length + ' hit=' + (!!m));
        if (m) {
          var data = JSON.parse(m[1]);
          var root = data && data.data ? data.data : data;
          var intentSf = root && root[0] && root[0].intent && root[0].intent.storefront;
          if (intentSf && !storefrontCache) storefrontCache = intentSf;
          sections = (root && root[0] && root[0].data && root[0].data.sections) || [];
          if (sections.length) break;
        }
      } catch (e) {
        lgWarn('AM browse parse failed:', e && e.message);
      }
    }
    // 1.3.8：网页没解析出来（下架、改版、被墙）时，至少把内容区榜单货架顶上，别让探索页空着
    if (!sections.length) {
      try {
        var fb = await regionChartSections();
        if (fb.length) {
          sections = fb;
          try { lgWarn('AM 货架：网页没解析出来，用内容区榜单兜底（' + fb.length + ' 条）'); } catch (e0) { }
        }
      } catch (e1) { }
    }
    // 1.3.8：网页货架之外再补歌单货架（去重靠 browseShelves/browsePlaylists 的 dedupById）
    try {
      var ks = await kwTask;
      if (ks.length) sections = sections.concat(ks);
      if (ks.length < 3) {
        var gs = await genrePlaylistSections().catch(function () { return []; });
        if (gs.length) sections = sections.concat(gs);
      }
    } catch (e2) { }
    try { coda.log.info('AM 货架：网页货架 ' + sections.length + ' 条，用时 ' + (Date.now() - tWeb) + 'ms'); } catch (e8) { }
    // 解析全失败时别把空结果缓存 30 分钟，下次进来还能再试
    if (sections.length) browseCommit(sections, sf, ep0);
    return sections;
  }

  function browseKind(item) {
    var cd = item.contentDescriptor || {};
    return cd.kind || null;
  }

  function browsePlaylist(item) {
    var cd = item.contentDescriptor || {};
    var id = (cd.identifiers && cd.identifiers.storeAdamID) || String(item.id);
    var title = (item.titleLinks && item.titleLinks[0] && item.titleLinks[0].title) || item.title || '';
    var creator = (item.subtitleLinks && item.subtitleLinks[0] && item.subtitleLinks[0].title) || item.subtitle || undefined;
    return {
      id: String(id),
      title: title,
      coverUrl: resolveArtwork(item.artwork),
      trackCount: undefined,
      creatorName: creator,
      type: 'playlist',
      data: { kind: 'playlists' },
    };
  }

  function browseSong(item) {
    var cd = item.contentDescriptor || {};
    var id = (cd.identifiers && cd.identifiers.storeAdamID) || String(item.id);
    var artist = (item.subtitleLinks && item.subtitleLinks[0] && item.subtitleLinks[0].title) || item.artistName || '';
    // 时长对跨源匹配很关键，SSR 里可能挂在 item 或 contentDescriptor 上
    var dur = Number(item.duration || cd.duration || 0);
    // 5.5.0：探索页货架是网页 SSR 抓来的，只有艺人**名字**、没有 id，宿主那行歌手名
    // 点了没反应。先按名字记忆（30 天落盘）同步补一次，命中就零请求；
    // 专辑 id 同理，能用记忆里的就补上。
    var albHit = null;
    try { albumMemoLoadSaved(); albHit = albumById[String(id)] || null; } catch (eBm) { }
    return {
      id: String(id),
      title: item.title || '',
      artists: artFillNames(artist ? [{ id: '', name: artist }] : []),
      album: albHit && albHit.id ? { id: String(albHit.id), name: albHit.name || '' } : undefined,
      durationMs: dur > 0 ? dur : undefined,
      coverUrl: resolveArtwork(item.artwork),
      data: { kind: 'songs' },
    };
  }

  function dedupById(list) {
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!x.id || seen[x.id]) continue;
      seen[x.id] = 1;
      out.push(x);
    }
    return out;
  }

  async function browsePlaylists() {
    var secs = await fetchBrowseSections();
    var out = [];
    secs.forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (browseKind(it) === 'playlist') out.push(browsePlaylist(it));
      });
    });
    return dedupById(out);
  }

  async function browseSongs() {
    var secs = await fetchBrowseSections();
    var out = [];
    secs.forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (browseKind(it) === 'song') out.push(browseSong(it));
      });
    });
    return dedupById(out);
  }

  function browseAlbum(item) {
    var cd = item.contentDescriptor || {};
    var id = (cd.identifiers && cd.identifiers.storeAdamID) || String(item.id);
    var artist = (item.subtitleLinks && item.subtitleLinks[0] && item.subtitleLinks[0].title) || item.subtitle || item.artistName || '';
    return {
      id: String(id),
      title: (item.titleLinks && item.titleLinks[0] && item.titleLinks[0].title) || item.title || '',
      artists: artFillNames(artist ? [{ id: '', name: artist }] : []),
      coverUrl: resolveArtwork(item.artwork),
      trackCount: undefined,
    };
  }

  function sectionTitle(s) {
    var hd = s.header;
    var t = '';
    if (hd && hd.item && hd.item.titleLink && hd.item.titleLink.title) t = hd.item.titleLink.title;
    else {
      var it = (s.items || [])[0] || {};
      t = it.heading || it.title || '';
    }
    t = String(t || '');
    // 2.3.5：货架标题按内容区语言出（港/台区繁體）。老落盘里存的是简体标题，
    // 「粤语 · 歌单」这种会一直挂在港区页面上，看着像没换干净。
    if (t && isHantSf(browseSfTag() || sfNowSync())) {
      var hasSuffix = / · 歌[单單]$/.test(t);
      t = hantWord(t.replace(/ · 歌[单單]$/, '')) + (hasSuffix ? ' · 歌單' : '');
    }
    return t;
  }

  // One shelf per SSR section that carries playlists. Section order matches the
  // web browse page; the host renders a horizontal row per shelf.
  async function browseShelves() {
    var secs = await fetchBrowseSections();
    var out = [];
    secs.forEach(function (s, i) {
      var pl = [];
      (s.items || []).forEach(function (it) {
        if (browseKind(it) === 'playlist') pl.push(browsePlaylist(it));
      });
      if (pl.length) out.push({ id: 'sec-' + i, title: sectionTitle(s) || '编辑精选', items: dedupById(pl) });
    });
    return out;
  }

  async function browseAlbums() {
    var secs = await fetchBrowseSections();
    var out = [];
    secs.forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (browseKind(it) === 'album') out.push(browseAlbum(it));
      });
    });
    return dedupById(out);
  }

  // ---- auth ----------------------------------------------------------------

  // Internal web account resource (not part of the public MusicKit REST contract).
  // Best-effort: returns the first resource, null otherwise.
  var MEMBERSHIP_TTL_MS = 30 * 60 * 1000;
  // 宿主设置页的会员副标题不是自由文本：它只认自己那张标签词表
  // （汽水会员 / 波点会员 / 波点大会员 / 音乐包 / 黑胶VIP / 黑胶SVIP / 绿钻 / 豪华绿钻 /
  //   超级会员 / VIP会员 / 豪华VIP / 超级VIP / 非会员），表外的字符串一律按「未知」处理，
  // 连真实的会员号也会显示「会员状态未知」。Apple Music 在这张表里没有专属名字，
  // 取最中性的「VIP会员」；裸的「会员」不在表内，别再用。
  var MEMBER_LABEL = 'VIP会员';
  // 负结论（非会员）只信 5 分钟：开机瞬间偶发 40015、店里会话没就绪都会造成假阴性，
  // 把假阴性钉半小时，等于把会员号按成非会员一屏。
  var MEMBERSHIP_NEG_TTL_MS = 5 * 60 * 1000;
  // 一台设备可能挂两个 Apple 账号（比如国区 + 美区），会员态是按账号算的，
  // 缓存必须带账号键，否则 A 账号的结论会顶到 B 账号头上
  function membershipKey(cred) {
    var c = cred || currentCred();
    var seed = String((c && (c.userid || c.token)) || '');
    if (!seed) return '';
    return seed.slice(-24);
  }
  function membershipStorageKey(key) { return 'am-membership:' + key; }
  function membershipCache(key) {
    if (!key) return null;
    try {
      var v = coda.storage.get(membershipStorageKey(key), null);
      return v && typeof v.v === 'boolean' && v.t ? v : null;
    } catch (e) { return null; }
  }
  function saveMembership(key, v) {
    if (!key) return;
    try { coda.storage.set(membershipStorageKey(key), { v: v, t: Date.now() }); } catch (e) {}
  }
  // 会员探测：账号资源 → 资料库（0.6 秒、订阅号必然过）→ 商务门户（慢，兜底）
  async function membershipProbe(cred) {
    try {
      // 资料库放最前：0.6 秒级，订阅号读得到（200）、没订阅的号回 40015，两种都能直接定论，
      // 不用先去等账号资源，也不用等商务门户那两跳各 6 秒的超时
      var lib = await libraryEntitlement(cred);
      if (lib === true) return true;
      if (lib === false) return false;
      var active = false;
      var res = await accountResource(cred);
      if (res) {
        var sub = res.subscription || (res.attributes && res.attributes.subscription);
        active = !!(sub && sub.active);
      }
      if (active) return true;
      var grayActive = await grayMembership(cred);
      if (grayActive === true) return true;
      if (grayActive === false) return false;
      return null;   // 三个来源都没答上来，别把「未知」当结论缓存
    } catch (e) { return null; }
  }
  var memberProbeInFlight = null;
  var memberKeyWarned = false;
  // 不阻塞地预热：宿主加载账号资料时调它，等用户点进设置页缓存里已经有结论
  function warmMembership(cred) {
    var key = membershipKey(cred);
    if (!key || memberProbeInFlight) return;
    var cached = membershipCache(key);
    if (cached && Date.now() - cached.t < MEMBERSHIP_TTL_MS) return;
    memberProbeInFlight = membershipProbe(cred).then(function (v) {
      if (v === true || v === false) saveMembership(key, v);
      return v;
    }).catch(function () { return null; }).then(function (v) {
      memberProbeInFlight = null;
      return v;
    });
  }

  // ===== 本地收藏库（1.7.0）=====================================================
  // 背景：Apple 资料库的写入是服务端权限，非会员账号一律被拒（40015 / subscription
  // required），插件绕不过去；而宿主那颗收藏星跟会员状态无关，只看插件有没有实现
  // favoriteChanges / playlistSubscriptions。所以「点了要亮、重开还在」只能插件自己记账：
  // Apple 侧写不进去时落到 coda.storage，读取时与 Apple 侧取并集。
  // 硬约束：判定为会员、或本地库为空的账号，走的分支与 1.6.9 完全相同，不新增任何请求。
  var LOCAL_PL_PREFIX = 'local.';          // 本地收藏的目录歌单 id 前缀
  var LOCAL_FAV_ID = 'local.fav';          // 本地「喜爱歌曲（本地）」系统歌单（非会员账号的喜欢列表入口，名字沿用 Apple 文案并标出本地）
  var LOCAL_OWN_PREFIX = 'local.own.';     // 本地新建的歌单 id 前缀
  var localLibMemo = { key: '', data: null };
  var localToastAt = 0;

  function localStoreKey() {
    var c = currentCred() || {};
    return 'am-locallib:' + String(c.userid || 'anon');
  }
  function localEmptyBook() { return { pl: {}, sg: {}, own: {} }; }
  function localLibData() {
    var k = localStoreKey();
    if (localLibMemo.data && localLibMemo.key === k) return localLibMemo.data;
    var d = null;
    try { d = coda.storage.get(k, null); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') d = localEmptyBook();
    if (!d.pl || typeof d.pl !== 'object') d.pl = {};
    if (!d.sg || typeof d.sg !== 'object') d.sg = {};
    if (!d.own || typeof d.own !== 'object') d.own = {};
    localLibMemo = { key: k, data: d };
    return d;
  }
  function localLibFlush() {
    var d = localLibMemo.data;
    if (!d) return false;
    try { coda.storage.set(localLibMemo.key, d); return true; }
    catch (e) { lgWarn('AM 本地收藏：写入失败 ' + ((e && e.message) || '')); return false; }
  }
  function localBookEmpty(d) {
    if (!d) return true;
    return !Object.keys(d.pl).length && !Object.keys(d.sg).length && !Object.keys(d.own).length;
  }
  /** 会员判定：只认本插件已经探测并缓存的结论；未知返回 null，绝不猜。 */
  function localKnownMember() {
    try {
      var k = membershipKey();
      var c = k ? membershipCache(k) : null;
      if (c && typeof c.v === 'boolean') return c.v;
    } catch (e) { }
    return null;
  }
  /** Apple 明确说「没订阅 / 没资料库权限」，或者本账号已知非会员，才允许本地兜底。 */
  function localFallbackAllowed(e) {
    var why = String((e && (e.body || e.message)) || '') + ' ' + String((e && e.code) || '');
    if (/40015|cloudlibrary|not.?subscri|subscri|membership|未订阅|没有资料库权限|资料库权限|拒绝写入/i.test(why)) return true;
    return localKnownMember() === false;
  }
  function localToast(msg) {
    try {
      if (Date.now() - localToastAt < 5000) return;
      localToastAt = Date.now();
      coda.ui.toast(msg);
    } catch (e) { }
  }
  function localSongKeyOf(s) {
    var cat = String((s && s.data && s.data.catalogId) || '');
    var id = String(keyOf(s) || '');
    if (/^\d+$/.test(cat)) return cat;
    if (/^\d+$/.test(id)) return id;
    return '';   // i.xxx 那类没有目录 id 的，记不住就干脆不记
  }
  // 1.7.0：同一首录音换区之后目录 id 会变，只按 id 记账会导致「星灭 + 列表重复」。
  // 记账时一并存 isrc 和「规范歌名|主艺人」指纹（时长差 3 秒内算同一条），
  // 判断时三种键都认。
  function favNormTitle(t) {
    var s = String(t || '');
    try { s = relayToSimplified(s); } catch (e) { }
    return s.toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】/g, ' ')
      .replace(/[^0-9a-z\u4e00-\u9fff\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]+/g, '');
  }
  function localSongFp(s) {
    var title = favNormTitle(s && s.title);
    if (!title) return '';
    var ar = '';
    try {
      var names = [], list = (s && s.artists) || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].name) names.push(list[i].name);
        else if (typeof list[i] === 'string') names.push(list[i]);
      }
      ar = relayArtistKeys(names)[0] || '';
    } catch (e) { ar = ''; }
    return title + '|' + ar;
  }
  function localDurNear(a, b) {
    var x = Number(a) || 0, y = Number(b) || 0;
    if (!x || !y) return true;              // 有一边没时长就不拿它否决
    return Math.abs(x - y) <= 3000;
  }
  function localSongIsrc(s) {
    var v = String((s && s.isrc) || (s && s.data && s.data.isrc) || '');
    return realIsrc(v) || '';
  }
  function localSongLiked(s) {
    var k = localSongKeyOf(s);
    var d;
    try { d = localLibData(); } catch (e) { return false; }
    if (k && d.sg[k]) return true;
    var isrc = localSongIsrc(s);
    var fp = localSongFp(s);
    if (!isrc && !fp) return false;
    for (var key in d.sg) {
      var e = d.sg[key];
      if (!e) continue;
      if (isrc && e.i === isrc) return true;
      if (fp && e.f === fp && localDurNear(e.dur, s && s.durationMs)) return true;
    }
    return false;
  }
  function localSongTrim(s) {
    var out = { id: String(keyOf(s) || (s && s.id) || '') };
    var trimIsrc = localSongIsrc(s);
    if (trimIsrc) out.isrc = trimIsrc;
    if (typeof s.durationMs === 'number') out.durationMs = s.durationMs;
    if (s && s.title) out.title = String(s.title);
    if (s && s.coverUrl) out.coverUrl = String(s.coverUrl);
    if (s && typeof s.durationMs === 'number') out.durationMs = s.durationMs;
    if (s && s.artists) out.artists = s.artists;
    if (s && s.album) out.album = s.album;
    var cat = String((s && s.data && s.data.catalogId) || '');
    if (/^\d+$/.test(cat)) out.data = { catalogId: cat };
    return out;
  }
  /** 本地库条目上的身份三件套：目录 id、isrc、指纹（+ 时长） */
  function localEntryOf(s) {
    var out = { i: localSongIsrc(s), f: localSongFp(s), dur: Number(s && s.durationMs) || 0 };
    return out;
  }
  /** 把「同一条录音的其他区条目」从本地库里清掉（换区重复的那份） */
  function localDropDup(d, s, keepKey) {
    var id = localEntryOf(s);
    if (!id.i && !id.f) return 0;
    var n = 0;
    for (var k in d.sg) {
      if (k === keepKey) continue;
      var e = d.sg[k];
      if (!e) continue;
      if ((id.i && e.i === id.i) || (id.f && e.f === id.f && localDurNear(e.dur, id.dur))) { delete d.sg[k]; n++; }
    }
    return n;
  }
  var LOCAL_SONG_CAP = 3000;   // coda.storage 一共 4 MB，留足余量
  function localSongSet(s, on, opts) {
    var d = localLibData();
    var k = localSongKeyOf(s);
    if (!k) return false;
    if (on) {
      // 1.7.0：先清掉同一条录音在别区的旧条目，否则换回来列表里会重复
      localDropDup(d, s, k);
      // 1.9.1：刚点完的喜欢给一段保护期，别下一轮列表刷新就当成「原版已取消」删掉
      var ent = localEntryOf(s);
      // 3.7.2：本机收藏的曲目（账号区没有这只录音）没有「等云端收录」这回事，
      // 保护期给足，否则 10 分钟一到就被镜像剪枝，星又灭了。
      var holdAt = (opts && opts.keepForever) ? (Date.now() + 3650 * 24 * 3600 * 1000) : Date.now();
      d.sg[k] = { s: localSongTrim(s), at: Date.now(), hold: holdAt, i: ent.i, f: ent.f, dur: ent.dur, lo: (opts && opts.keepForever) ? 1 : undefined };
      var keys = Object.keys(d.sg);
      if (keys.length > LOCAL_SONG_CAP) {
        keys.sort(function (a, b) { return (d.sg[a].at || 0) - (d.sg[b].at || 0); });
        var drop = keys.slice(0, keys.length - LOCAL_SONG_CAP);
        for (var i = 0; i < drop.length; i++) delete d.sg[drop[i]];
      }
    } else {
      delete d.sg[k];
      localDropDup(d, s, '');   // 换区后 id 不同：同一条录音的其他条目一起灭
    }
    return localLibFlush();
  }
  /** 1.7.0：把一批喜欢行里的目录 id 换成当前区服的 id，并按 isrc 去重。
   *  宿主只认当前区服那套 id，旧区的 id 一律查不到（表现为「星全是空心」）。 */
  function favRemapRows(rows) {
    var sf = libSfNow();
    var out = [], seen = {}, seenIsrc = {};
    for (var i = 0; i < (rows || []).length; i++) {
      var r = rows[i];
      if (!r) continue;
      var is = String(r.isrc || '') || '';
      if (is && seenIsrc[is]) continue;
      var cat = is ? libCatFor(is) : '';
      if (cat && String(r.id) !== cat) {
        r.id = cat;
        r.data = r.data || {};
        r.data.catalogId = cat;
      }
      if (r.id && seen[r.id]) continue;
      if (r.id) seen[r.id] = 1;
      if (is) seenIsrc[is] = 1;
      out.push(r);
    }
    return out;
  }
  var localCatEnsureAt = {};
  async function localCatEnsure() {
    var sf = libSfNow();
    if (!sf) return 0;
    if (localCatEnsureAt[sf] && Date.now() - localCatEnsureAt[sf] < 10 * 60 * 1000) return 0;
    localCatEnsureAt[sf] = Date.now();
    var d = localLibData();
    var list = [];
    for (var k in d.sg) {
      var e = d.sg[k];
      if (e && e.i) list.push(e.i);
    }
    if (!list.length) return 0;
    var got = await isrcCatResolveBatch(list, sf);
    return got;
  }
  function localLikedSongRows() {
    var d = localLibData();
    var sf = libSfNow();
    var out = [], ats = {}, seenId = {}, seenIsrc = {};
    for (var k in d.sg) {
      var e = d.sg[k];
      if (!e || !e.s) continue;
      var src = e.s;
      var one = {};
      for (var f in src) one[f] = src[f];
      one.artists = src.artists;
      one.album = src.album;
      one.data = src.data ? { catalogId: src.data.catalogId } : {};
      // 1.7.0：当前区服认得的目录 id 优先。宿主拿旧区的 id 去 likedTrackIDs 里查，
      // 永远查不到，星就是灰的；换成当前区的 id 才亮。
      var altCat = e.i ? libCatFor(e.i) : '';
      if (altCat) { one.id = altCat; one.data.catalogId = altCat; }
      if (seenId[one.id]) continue;
      if (e.i && seenIsrc[e.i]) continue;
      seenId[one.id] = 1;
      if (e.i) seenIsrc[e.i] = 1;
      // 3.7.5：本机收藏的那几条在列表里标出来
      if (e.lo) one.album = markLocalOnlyAlbum(one.album);
      one.isLiked = true; one.liked = true; one.favorite = true; one.isFavorite = true;
      out.push(one);
      ats[one.id] = e.at || 0;
    }
    out.sort(function (x, y) { return (ats[y.id] || 0) - (ats[x.id] || 0); });
    return out;
  }
  // 1.7.1：目录歌单 id 不只纯数字。Apple 编辑歌单（每周热门 / 年度最热 / A-List 这类）
  // 的目录 id 是 32 位十六进制，形如 pl.bd4ebee971d243cbb47f363617abeefe。
  // 1.7.0 只认 /^\d+$/，这类歌单点收藏时 key 算成空 → 本地没记账 → 星还是灰的。
  function localCatOk(x) {
    var s = String(x || '');
    if (!s) return false;
    if (s.indexOf(LOCAL_OWN_PREFIX) === 0) return false;
    if (s.indexOf(LOCAL_PL_PREFIX) === 0) s = s.slice(LOCAL_PL_PREFIX.length);
    if (s.indexOf('pl.') === 0) s = s.slice(3);
    if (!s || s.indexOf('own.') === 0) return false;
    if (s.indexOf('p.') === 0 || s.indexOf('i.') === 0) return false;   // 资料库 id 不是目录 id
    return /^[0-9a-zA-Z][0-9a-zA-Z._\-]{2,}$/.test(s);
  }
  function localCatNorm(x) {
    var s = String(x || '');
    if (s.indexOf(LOCAL_PL_PREFIX) === 0) s = s.slice(LOCAL_PL_PREFIX.length);
    if (s.indexOf('pl.') === 0) s = s.slice(3);
    return s;
  }
  /** 非会员账号的「喜爱歌曲」：资料库里没有 Apple 那条「喜爱歌曲」，
   *  于是「音乐库」里一个喜欢入口都没有。用本地喜欢列表拼一条系统歌单顶上。
   *  字段取值沿用资料库歌单：isLiked=false（不是 _liked 那套「我喜欢」标记，避免宿主把星锁死）、
   *  isSubscribed=true。 */
  function localFavRow() {
    var rows = localLikedSongRows();
    if (!rows.length) return null;
    var cover = '';
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].coverUrl) { cover = String(rows[i].coverUrl); break; }
    }
    return {
      id: LOCAL_FAV_ID,
      // 1.8.3：会员态不标「（本地）」，归到 Apple 原版那条；非会员 / 过期才标出本地
      title: localKnownMember() === true ? '喜爱歌曲' : '喜爱歌曲（本地）',
      coverUrl: cover,
      trackCount: rows.length,
      type: 'playlist',
      // 1.8.9：宿主靠 isLiked（模型层落到 _liked）认「我喜欢」这条歌单。以前写 false，
      // 宿主认不出来，收藏歌曲后提示的是它内置的「我喜欢的音乐」，和音乐库里的
      // 「喜爱歌曲（本地）」对不上。
      isLiked: true,
      isOwned: false,
      isSubscribed: true,
      data: { localOnly: true, favorites: true, _liked: true },
    };
  }
  function localPlKeyOf(pl) {
    var d = (pl && pl.data) || {};
    var cat = String(d.catalogId || '');
    if (localCatOk(cat)) return localCatNorm(cat);
    var id = String(keyOf(pl) || '');
    if (id.indexOf(LOCAL_OWN_PREFIX) === 0) return '';
    if (localCatOk(id)) return localCatNorm(id);
    return '';
  }
  function localPlHas(pl) {
    var k = localPlKeyOf(pl);
    if (!k) return false;
    try { return !!localLibData().pl[k]; } catch (e) { return false; }
  }
  function localPlSet(pl, on) {
    var d = localLibData();
    var k = localPlKeyOf(pl);
    if (!k) return false;
    if (on) {
      d.pl[k] = {
        cat: k,
        title: String((pl && pl.title) || ''),
        coverUrl: String((pl && pl.coverUrl) || ''),
        creatorName: String((pl && pl.creatorName) || ''),
        trackCount: (pl && typeof pl.trackCount === 'number') ? pl.trackCount : 0,
        at: Date.now(),
        // 1.8.8：刚点完收藏的条目，给 Apple 一点时间把资料库条目建出来，别下一轮刷新就判它是幽灵删掉
        hold: Date.now(),
      };
    } else delete d.pl[k];
    if (on) { try { plMarkBack(String(k)); } catch (e) { } }
    return localLibFlush();
  }
  // 1.8.6：Apple 侧确认删掉的 p.xxx，把本地镜像里对应那条一起删掉（不是只隐藏显示）
  function localPlDropMirror(pid) {
    var id = String(pid || '');
    if (!id) return false;
    var d = localLibData();
    var hits = [], k;
    for (k in d.pl) {
      var e = d.pl[k] || {};
      if (String(e.pid || '') === id || k === id) hits.push(k);
    }
    if (!hits.length) {
      try {
        var mp = plMapAll();
        var cat = mp[id];
        if (cat && d.pl[cat]) hits.push(cat);
      } catch (e2) { }
    }
    for (var i = 0; i < hits.length; i++) delete d.pl[hits[i]];
    if (hits.length) { try { countDirty = true; } catch (e3) { } localLibFlush(); }
    return hits.length > 0;
  }
  // 1.8.5：本地歌单在非会员 / 会员过期时统一带「（本地）」后缀，会员态归到 Apple 原版那条，不带标识
  function localPlTitle(t) {
    var s = String(t || '');
    if (localKnownMember() === true) return s;
    if (/（本地）\s*$/.test(s)) return s;
    return s ? s + '（本地）' : '本地歌单（本地）';
  }
  function localPlObject(e) {
    // 镜像进来的资料库歌单只有 p.xxx（目录 id 没认出来），id 就照原样给，
    // 会员期才不会出现「同一条歌单两个 id」；非会员期照样能靠它显示卡片
    var pid = String(e.cat || '').indexOf('p.') === 0 ? String(e.cat) : (LOCAL_PL_PREFIX + e.cat);
    return {
      id: pid,
      title: localPlTitle(e.title),
      coverUrl: e.coverUrl || '',
      trackCount: e.trackCount || 0,
      creatorName: e.creatorName || undefined,
      type: 'playlist',
      isLiked: false,          // 绝不能是 true：宿主会把 _liked 当成「我喜欢」，星标就废了
      isOwned: false,
      isSubscribed: true,
      // 卡片上的「N 首」读的是 data.trackCount（不是顶层），顶层保留给排序与详情用
      data: { catalogId: e.cat, localOnly: true, at: e.at || 0, trackCount: e.trackCount || 0 },
    };
  }
  function localOwnObject(o) {
    var cover = '';
    for (var i = 0; i < (o.songs || []).length; i++) {
      if (o.songs[i] && o.songs[i].coverUrl) { cover = o.songs[i].coverUrl; break; }
    }
    return {
      id: o.id,
      title: localPlTitle(o.name || '我的歌单'),
      coverUrl: cover,
      trackCount: (o.songs || []).length,
      type: 'playlist',
      isLiked: false,
      isOwned: true,
      isSubscribed: true,
      data: { localOnly: true, at: o.at || 0 },
    };
  }
  function localPlaylistRows() {
    var d = localLibData();
    var out = [];
    for (var k in d.pl) { if (d.pl[k]) out.push(localPlObject(d.pl[k])); }
    for (var k2 in d.own) { if (d.own[k2]) out.push(localOwnObject(d.own[k2])); }
    out.sort(function (x, y) { return ((y.data || {}).at || 0) - ((x.data || {}).at || 0); });
    return out;
  }
  function localOwnCreate(name) {
    var d = localLibData();
    var id = LOCAL_OWN_PREFIX + Date.now().toString(36);
    d.own[id] = { id: id, name: String(name || '我的歌单'), songs: [], at: Date.now() };
    if (!localLibFlush()) throw coda.sources.error('storage-full', '本地存不下了，先在设置里清一点插件数据');
    return localOwnObject(d.own[id]);
  }
  function localOwnTracks(pl, songs, adding) {
    var d = localLibData();
    var id = String(keyOf(pl) || '');
    var o = d.own[id];
    if (!o) throw coda.sources.error('not-found', '这个本地歌单已经不在了');
    o.songs = o.songs || [];
    var have = {};
    for (var i = 0; i < o.songs.length; i++) have[localSongKeyOf(o.songs[i]) || String(o.songs[i].id)] = 1;
    if (adding) {
      for (var j = 0; j < (songs || []).length; j++) {
        var k = localSongKeyOf(songs[j]) || String(keyOf(songs[j]) || '');
        if (!k || have[k]) continue;
        have[k] = 1;
        o.songs.push(localSongTrim(songs[j]));
      }
    } else {
      var drop = {};
      for (var m = 0; m < (songs || []).length; m++) {
        var dk = localSongKeyOf(songs[m]) || String(keyOf(songs[m]) || '');
        if (dk) drop[dk] = 1;
      }
      o.songs = o.songs.filter(function (x) { return !drop[localSongKeyOf(x) || String((x && x.id) || '')]; });
    }
    if (!localLibFlush()) throw coda.sources.error('storage-full', '本地存不下了，先在设置里清一点插件数据');
  }
  function localOwnRename(pl, name) {
    var d = localLibData();
    var o = d.own[String(keyOf(pl) || '')];
    if (!o) throw coda.sources.error('not-found', '这个本地歌单已经不在了');
    o.name = String(name || '').trim() || o.name;
    localLibFlush();
    return localOwnObject(o);
  }
  function localOwnDelete(pl) {
    var d = localLibData();
    delete d.own[String(keyOf(pl) || '')];
    localLibFlush();
  }
  function localOwnDetail(id) {
    var d = localLibData();
    var o = d.own[id];
    if (!o) throw coda.sources.error('not-found', '这个本地歌单已经不在了');
    var rows = (o.songs || []).map(function (x) {
      var one = {};
      for (var kk in x) one[kk] = x[kk];
      var on = localSongLiked(one);
      one.isLiked = on; one.liked = on; one.favorite = on; one.isFavorite = on;
      return one;
    });
    var row = localOwnObject(o);
    return {
      playlist: row,
      songs: rows,
      isLiked: false,
      isSubscribed: true,
      isOwned: true,
    };
  }

  // 音质档位：AM 的标签只出现在 ?extend=audioTraits 的 catalog 单条响应里
  var qualityCache = {};
  var QUALITY_TTL_MS = 10 * 60 * 1000;
  async function audioTraitsOf(id) {
    var hit = qualityCache[id];
    if (hit && Date.now() - hit.t < QUALITY_TTL_MS) return hit.v;
    var traits = null;
    try {
      var sf = await storefront();
      // 2.4.26：锁国区后曲目 id 多是国区的，先问国区再回内容区，音质菜单才不会整排消失
      var qChain = (detailLockOn() && sf !== CN_SF) ? [CN_SF, sf] : [sf];
      var json = null;
      for (var qc = 0; qc < qChain.length && !json; qc++) {
        try {
          json = await api('/v1/catalog/' + qChain[qc] + '/songs/' + id, {
            quiet: true,
            timeout: 6000,
            query: { extend: 'audioTraits' },
          });
        } catch (eQt) {
          if (qc === qChain.length - 1) throw eQt;
        }
      }
      var row = dataList(json)[0];
      var a = (row && row.attributes) || {};
      traits = Array.isArray(a.audioTraits) ? a.audioTraits : [];
    } catch (e) { traits = null; }
    if (traits) qualityCache[id] = { t: Date.now(), v: traits };
    return traits;
  }
  // 宿主认得的档位只有 standard / higher / exhigh / lossless / hires /
  // jymaster / jyeffect 这七个，自造的 key 会被整行丢掉；qualityOptions 也只吃
  // quality + title，没有置灰字段，所以只列真能换出声的四档：128k / 320k /
  // flac16 / flac24。「较高 192k」内置源没这道，「Hi-Res 24bit」与母带同源。
  var QUALITY_TIERS_BASE = [
    { quality: 'standard', title: '标准 · 128 kbps' },
    { quality: 'exhigh', title: '极高 · 320 kbps' },
    { quality: 'lossless', title: '无损 · FLAC 16-bit' },
    { quality: 'jymaster', title: '母带 · 24-bit' },
  ];
  var QUALITY_TIER_ATMOS = { quality: 'jyeffect', title: '杜比全景声' };
  function qualityTiers(traits) {
    var out = QUALITY_TIERS_BASE.slice();
    if ((traits || []).indexOf('dolby-atmos') >= 0) out.push(QUALITY_TIER_ATMOS);
    return out;
  }

  async function accountResource(cred) {
    try {
      var me = await api('/v1/me/account', { cred: cred });
      return me.data && me.data[0] || null;
    } catch (e) {
      return null;
    }
  }

  async function socialResource(cred) {
    try {
      var me = await api('/v1/me/social/profile', { cred: cred });
      return me.data && me.data[0] || null;
    } catch (e) {
      return null;
    }
  }

  // ---- gray area: commerce / Apple-ID web side ----------------------------
  // The AMP account/social resources deliberately omit display name, avatar and
  // subscription. The finance-app web player instead reads the MZFinance account
  // model and the music subscription status from the buy.itunes.apple.com store
  // session. These are not part of the public MusicKit contract: they require a
  // store cookie the AM web login may not carry, and the response shape can
  // change. Everything below is best-effort and degrades to null on any failure.
  var COMMERCE_BASE = 'https://buy.itunes.apple.com/WebObjects/MZFinance.woa/wa/';
  var FINANCE_BASE = 'https://finance-app.itunes.apple.com/WebObjects/MZFinance.woa/wa/';
  var WEB_INFO_URL = 'https://buy.music.apple.com/account/web/info';
  var SIMPLE_PROFILE_URL = 'https://amp-account.itunes.apple.com/account/v1/simpleProfile/info';

  // JSON GET against a commerce host with the captured store session.
  // Returns parsed JSON, or null on non-JSON / auth failure.
  async function commerceJson(url) {
    var cred = currentCred();
    var headers = { 'Origin': HOME, 'Accept': 'application/json' };
    if (cred && cred.cookie) headers['Cookie'] = cred.cookie;
    if (cred && cred.token) headers['Music-User-Token'] = cred.token;
    if (devToken) headers['Authorization'] = 'Bearer ' + devToken;
    var res = await coda.net.fetch(url, { headers: headers, timeout: 6000 });
    var text = await res.text();
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  async function grayFetch(path, method) {
    var cred = currentCred();
    var headers = { 'Origin': HOME, 'Accept': 'application/json, text/html, */*' };
    if (cred && cred.cookie) headers['Cookie'] = cred.cookie;
    if (cred && cred.token) headers['Music-User-Token'] = cred.token;
    var bases = [COMMERCE_BASE, FINANCE_BASE];
    var last = null;
    for (var i = 0; i < bases.length; i++) {
      try {
        var res = await coda.net.fetch(bases[i] + path, {
          method: method || 'GET',
          headers: headers,
          timeout: 6000,
        });
        var text = await res.text();
        var json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        last = { status: res.status, json: json, text: text };
        // JSON body means the store session accepted the request; stop there.
        if (json) return last;
      } catch (e) {
        last = { status: 0, json: null, text: String(e) };
      }
    }
    return last;
  }

  var CJK_RE = /[一-鿿]/;

  // Apple splits the billing name into firstName / lastName. CJK names are
  // surname-first (锅 + 小洋 = 锅小洋); Western names keep first-last order.
  function composeName(first, last) {
    first = (first || '').trim();
    last = (last || '').trim();
    if (!first && !last) return undefined;
    if (first && last) {
      return (CJK_RE.test(first) || CJK_RE.test(last)) ? last + first : first + ' ' + last;
    }
    return first || last;
  }

  // Flatten nested billingInfo.address / billingInfo.name so the name fields
  // resolve whether the portal nests them or returns them top-level.
  function grayFlatten(attr, out) {
    if (!attr || typeof attr !== 'object') return;
    Object.keys(attr).forEach(function (k) {
      var v = attr[k];
      if (v && typeof v === 'object') grayFlatten(v, out);
      else out[k] = v;
    });
  }

  function grayNameFrom(attr) {
    if (!attr) return undefined;
    var flat = {};
    grayFlatten(attr, flat);
    var first = flat.billingFirstName || flat.firstName || '';
    var last = flat.billingLastName || flat.lastName || '';
    var full = composeName(first, last);
    return flat.accountName || flat.displayName || flat.nickname || full ||
      flat.addressOfficialLineFirst || flat.addressInfo || flat.email || undefined;
  }

  function grayAttr(j) {
    if (!j) return null;
    return j.attributes || (j.data && j.data.attributes) || (j.data && j.data[0] && j.data[0].attributes) || j;
  }

  async function grayAccount(cred) {
    // 1) + 2) 两个商务接口互不依赖，并行发，谁先给名字用谁（原来串行，各 20 秒超时，慢的时候登录要等一分多钟）
    var safe = function (p) { return p.catch(function () { return null; }); };
    var both = await Promise.all([safe(commerceJson(WEB_INFO_URL)), safe(commerceJson(SIMPLE_PROFILE_URL))]);
    var info = both[0];
    if (info && (info.firstName || info.lastName || info.email)) {
      var nm = composeName(info.firstName, info.lastName) || info.email;
      if (nm) return { nickname: nm, avatarUrl: undefined };
    }
    var prof = both[1];
    var sp = prof && (prof.sponsor || (prof.data && prof.data.sponsor));
    if (sp && (sp.firstName || sp.lastName || sp.appleId)) {
      var nm2 = composeName(sp.firstName, sp.lastName) || sp.appleId;
      if (nm2) return { nickname: nm2, avatarUrl: undefined };
    }

    // 3) Legacy MZFinance accountSummary (often gated behind a client challenge).
    try {
      var r = await grayFetch('accountSummary');
      var j = r.json;
      if (!j || j.errorNumber) {
        // 200 但没有账号信息是常态（没有商店会话），不值得报 warn
        coda.log.info('AM gray account: no profile', 'status=' + r.status);
        return null;
      }
      var attr = grayAttr(j);
      var name = grayNameFrom(attr);
      var avatar = attr.avatarArtwork || attr.avatar || attr.avatarUrl;
      if (!name && !avatar) {
        grayDump('AM gray account: no name/avatar', 'keys=' + Object.keys(attr || {}).join(','));
        return null;
      }
      return { nickname: name || undefined, avatarUrl: avatar ? artworkUrl(avatar) : undefined };
    } catch (e) {
      return null;
    }
  }

  async function grayMembership(cred) {
    try {
      var r = await grayFetch('getSubscriptionInfoSrv?detail=lite&subscriptionType=music');
      var j = r.json;
      if (!j || j.errorNumber) return null;
      var sub = j.subscription || j.attributes || j;
      var premium = { Premium: 1, Family: 1, Voice: 1 };
      var active = !!(sub.active || sub.isSubscribed ||
        premium[sub.subscriberType] || premium[sub.subscriptionType]);
      return active;
    } catch (e) {
      return null;
    }
  }

  /** 资料库读不读得到，是会员态最硬的一条旁证（1.5.9 起）：
   *  订阅中的账号一定读得到资料库；没订阅（或所在地区不开放云资料库）时 Apple 一律回
   *  400 + 40015 + "privilege: CloudLibrary"。用 apiRaw 裸探，不走 api()：那条路会弹 toast、
   *  写 warn，后台判会员不该吵人。返回 true / false / null（401、403、5xx、超时都不算结论）。 */
  async function libraryEntitlement(cred) {
    try {
      for (var attempt = 0; attempt < 2; attempt++) {
        if (attempt) { try { await sleep(400); } catch (e) {} }
        var r = await apiRaw('/v1/me/library/playlists', { cred: cred, query: { limit: 1 } });
        if (r && r.ok) return true;
        if (r && r.status === 400) {
          var body = '';
          try { body = await r.text(); } catch (e) { body = ''; }
          // 只有两次都回 40015 才算"没订阅"；一次就下结论容易碰上开机瞬间的假阴性
          if (/40015|CloudLibrary/i.test(body)) continue;
        }
        return null;
      }
      return false;
    } catch (e) { return null; }
  }

  function artworkUrl(value) {
    if (!value) return undefined;
    if (typeof value === 'string') return resolveArtwork({ url: value });
    return resolveArtwork(value);
  }

  // 结构探测只在第一次失败时给一行线索，方便以后排查取不到名字/头像，不刷屏
  var grayProbeDumped = false;
  function grayDump(what, detail) {
    if (grayProbeDumped) return;
    grayProbeDumped = true;
    lgWarn(what, detail);
  }

  // ---- avatar from the social profile page ---------------------------------
  // media-user-token 只覆盖媒体库与播放，Apple ID 的头像不在任何 /v1/me 资源里
  // （实测 account 只剩 restrictions、social 只剩那堆隐私布尔）。
  // 社交资料本身有公开页 music.apple.com/profile/…，页面的 artwork/og:image 是
  // 唯一能拿到"用户真头像"的地方；拿不到就保持默认占位，不报错、不刷日志。

  var AVATAR_OK_MS = 7 * 24 * 60 * 60 * 1000;
  var AVATAR_FAIL_MS = 60 * 60 * 1000;
  var avatarCache = {};

  function profilePageCandidates(social) {
    var a = (social && social.attributes) || {};
    var out = [];
    var push = function (value) {
      var u = String(value || '').trim();
      if (!u) return;
      if (u.indexOf('//') === 0) u = 'https:' + u;
      if (u.indexOf('http') !== 0) {
        if (u.charAt(0) !== '/') u = '/' + u;
        u = 'https://music.apple.com' + u;
      }
      if (u.indexOf('music.apple.com') < 0) return;
      if (!/\/profile\//.test(u)) return;
      u = u.split('#')[0];
      if (out.indexOf(u) < 0) out.push(u);
    };
    push(a.url);
    push(a.href);
    push(a.shareUrl);
    if (a.handle) push('/profile/' + encodeURIComponent(String(a.handle)));
    var id = String((social && social.id) || '');
    if (id && !/^https?:/.test(id) && id.indexOf('/') !== 0) {
      push('/profile/' + encodeURIComponent(id));
    }
    return out;
  }

  function decodeLite(text) {
    return String(text || '')
      .replace(/&amp;/g, '&').replace(/&#x2F;/g, '/').replace(/&#47;/g, '/')
      .replace(/&quot;/g, '"').replace(/\\u002F/g, '/').replace(/\\\//g, '/');
  }

  function avatarFromHtml(html) {
    if (!html) return '';
    // 优先页面内嵌的 artwork/avatar 对象（那才是头像），其次 og:image
    var pats = [
      /"avatar"\s*:\s*\{\s*"url"\s*:\s*"([^"]+)"/i,
      /"artwork"\s*:\s*\{\s*"url"\s*:\s*"([^"]+)"/i,
      /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i,
    ];
    for (var i = 0; i < pats.length; i++) {
      var m = pats[i].exec(html);
      if (!m) continue;
      var url = decodeLite(m[1]);
      if (!url) continue;
      if (url.indexOf('http') !== 0 && url.indexOf('//') !== 0) continue;
      // 分享占位图不是头像
      if (/apple-music-og|og-image|social-profile-default|DefaultArtwork/i.test(url)) continue;
      return url;
    }
    return '';
  }

  async function avatarFromProfilePage(cred, social) {
    var userId = String((social && social.id) || (cred && cred.userid) || 'am');
    var hit = avatarCache[userId];
    var now = Date.now();
    if (hit && now - hit.at < hit.ttl) return hit.url || undefined;
    var pages = profilePageCandidates(social).slice(0, 2);
    for (var i = 0; i < pages.length; i++) {
      try {
        var page = await coda.net.fetch(pages[i], { timeout: 5000 });
        if (!page || !page.ok) continue;
        var found = avatarFromHtml(await page.text());
        if (found) {
          var fixed = resolveArtwork({ url: found }) || found;
          avatarCache[userId] = { url: fixed, at: now, ttl: AVATAR_OK_MS };
          coda.log.info('AM avatar: from profile page');
          return fixed;
        }
      } catch (e) { /* 单页失败不影响 */ }
    }
    avatarCache[userId] = { url: '', at: now, ttl: AVATAR_FAIL_MS };
    coda.log.info('AM avatar: none');
    return undefined;
  }

  // ---- 兜底头像：Apple Music 应用图标 -------------------------------------
  // 拿不到用户真头像时用它，地址取 Apple 自己的 CDN（512×512 JPEG）。
  // 选它是因为永久：Apple 不会删自家资源，也不存在第三方图床过期、仓库迁移的问题；
  // 代价是只能黑白音符，没有彩色版本。
  var APPLE_MUSIC_ICON = 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ef/cf/1e/efcf1ef2-c20a-0363-c9eb-4f1de6bad7ec/musicValkyrie-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg';

  function appleMusicIcon() {
    return APPLE_MUSIC_ICON;
  }

  // ---- 账号区服标签 --------------------------------------------------------
  // 国区版强制按 cn 取内容，可账号本身可能在美区/港区，登录后光看昵称分不清。
  // 这里单独取一次账号真实店面（不走 storefront()，那个会被 FORCE_STOREFRONT 顶掉）。
  var acctSfCache = null;

  var REGION_LABELS = {
    cn: '国区', us: '美区', hk: '港区', mo: '澳门', tw: '台湾',
    jp: '日区', kr: '韩区', sg: '新加坡', my: '马来西亚', th: '泰国',
    ph: '菲律宾', id: '印尼', vn: '越南', in: '印度', au: '澳区',
    nz: '新西兰', gb: '英区', ie: '爱尔兰', de: '德区', fr: '法区',
    it: '意大利', es: '西班牙', nl: '荷兰', be: '比利时', ch: '瑞士',
    at: '奥地利', se: '瑞典', no: '挪威', dk: '丹麦', fi: '芬兰',
    pl: '波兰', pt: '葡萄牙', ru: '俄罗斯', tr: '土耳其', ua: '乌克兰',
    cz: '捷克', gr: '希腊', hu: '匈牙利', ro: '罗马尼亚', il: '以色列',
    ae: '阿联酋', sa: '沙特', za: '南非', br: '巴西', mx: '墨西哥',
    ar: '阿根廷', cl: '智利', co: '哥伦比亚', pe: '秘鲁', ca: '加拿大',
  };

  function regionLabel(id) {
    var k = String(id || '').toLowerCase();
    return REGION_LABELS[k] || k.toUpperCase();
  }

  async function meStorefront(cred) {
    if (acctSfCache) return acctSfCache;
    try {
      var r = await api('/v1/me/storefront', { cred: cred });
      var st = r && r.data && r.data[0];
      if (st && st.id) {
        acctSfCache = {
          id: String(st.id).toLowerCase(),
          name: (st.attributes && st.attributes.name) || '',
        };
        return acctSfCache;
      }
    } catch (e) {}
    return null;
  }

  async function getProfile(cred, opts) {
    opts = opts || {};
    // 账号资源、社交资料、商务会话三路并行；原来串行，慢的时候光这一步就要几十秒
    var parts = await Promise.all([accountResource(cred), socialResource(cred), grayAccount(cred)]);
    var res = parts[0];
    var social = parts[1];
    var gray = parts[2];
    var a = (res && res.attributes) || {};
    var s = (social && social.attributes) || {};
    var nickname = a.name || a.displayName || a.nickname || a.email ||
      s.displayName || s.name || s.handle || 'Apple Music';
    // Photo may live on either the account resource or the social profile.
    var avatar = artworkUrl(a.avatarArtwork) || artworkUrl(a.avatar) || artworkUrl(a.artwork) ||
      artworkUrl(s.avatarArtwork) || artworkUrl(s.artwork) || artworkUrl(s.avatar);
    // Gray area 的结果已经在上面并行拿回来了，这里只做优先级覆盖
    if (gray && gray.nickname) nickname = gray.nickname;
    if (!avatar && gray && gray.avatarUrl) avatar = gray.avatarUrl;
    if (!avatar) {
      if (opts.skipAvatar) {
        // 登录当下零请求，先用内置图标顶上；进账号页再换成真头像
        avatar = appleMusicIcon();
      } else {
        avatar = await avatarFromProfilePage(cred, social);
        if (!avatar) avatar = appleMusicIcon();
      }
    }
    // MusicKit exposes no Apple ID display name; fall back to the storefront name.
    var sfp = await meStorefront(cred);
    if (nickname === 'Apple Music' && sfp && sfp.name) nickname = sfp.name;
    // 昵称后面挂区服：登录后一眼看出这个号是国区还是外区
    if (sfp && sfp.id) nickname = nickname + ' · ' + regionLabel(sfp.id);
    var userId = cred.userid || (res && res.id) || (social && social.id) ||
      (cred.token ? cred.token.slice(0, 40) : 'am-user');
    var profile = { userId: userId, nickname: nickname };
    if (avatar) profile.avatarUrl = avatar;
    return profile;
  }

  /** 换账号 / 重新登录时把跟账号绑定的缓存全部清掉，否则会看到上一个账号的痕迹 */
  function resetCaches() {
    try { artMemo = {}; artMemoAt = 0; artMemoSavedAt = 0; coda.storage.remove(artMemoPersistKey()); } catch (e) { }
    ratingCache = {};
    ratingDenied = { 'library-songs': false, songs: false };
    favCache = null;
    likedLogged = false;
    songCache = {};
    songCacheAt = 0;
    countCache = {};
    countCacheAt = 0;
    recCache = null;
    recPending = null;
    browsePending = null;
    homeSongsPending = null;
    previewCache = {};
    storefrontCache = null;
    acctSfCache = null;
    // 账号区是会变的：换号后 12 小时的那份落盘必须作废，否则还拿旧账号的区去写资料库
    acctSfStore = '';
    try { coda.storage.remove('am-acctsf:' + SESSION_SLOT); } catch (eAcct) { }
    browseCache = null;
    // 1.4.5：这三份缓存都是「按区/按账号」的，换区换账号必须一起清
    try { kwSecsCache = { at: 0, sf: '', sections: [] }; } catch (e) { }
    try { chartRowsCache = { at: 0, sf: '', rows: null }; } catch (e) { }
    try { chartTopCache = { key: '', at: 0, rows: null }; } catch (eTop) { }
    // 1.5.9：两份分行缓存 + 碎片表一起作废（换区后分类完全不同）
    try { exploreRowsCache = { 0: { at: 0, rows: null }, 1: { at: 0, rows: null } }; } catch (e) { }
    try { exploreSpill = { 0: [], 1: [] }; } catch (eSpill) { }
    // 2.2.6：歌单详情的内存 + 落盘也一起作废（详情里带本区名字、曲目和订阅状态）
    try { plDetailCache = {}; plDetailKeys = []; plDiskPurge(); } catch (ePld) { }
    avatarCache = {};
    cloudLibraryDenied = false;
    aliveAt = 0;
    aliveVal = true;
    failSeen = {};
    failSeenCount = 0;
    // 1.4.5 新增的索引与 1.4.6 的联想缓存，之前没在复位里，换账号会带出旧账号的
    // 「已收藏 / 已关注」标记
    libPlIndex = null; libPlRowsCache = null;
    // 2.3.6：换号后必须按新账号重新取落盘，不能让上个账号那份「已加载」挡着
    libPlRowsLoaded = false; favPersistLoaded = false;
    includeCatBroken = false;
    libAlbIndex = null; albumRowsCache = null;
    libArIndex = null;
    libIncludeBroken = { albums: false, artists: false };
    suggestCache = {};
    homeSongsCache = { at: 0, items: [] };
    plLiked = null;
    plPending = null;
    lastCatalogStorefront = '';
  }

  loadSession();

  // ---- relay: 跨源接力 -----------------------------------------------------
  // 只在插件内部使用：AM 曲目不能播，宿主那把「全字段对齐」的尺子又太严，
  // 所以自己搜、自己挑、自己取流。两个源都是免登录就能拿完整 128k mp3。

  var RELAY_UA_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  var RELAY_UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  // 3.4.4：验链要按「播放器」的身份验。AVPlayer 发的是 AppleCoreMedia，
  // 有些 CDN（酷我最明显）对插件 UA 放行、对播放器 UA 直接 410，用插件的 UA 探等于白探。
  var RELAY_UA_PLAYER = 'AppleCoreMedia/1.0.0.20L489 (iPhone; U; CPU OS 16_4 like Mac OS X; zh_cn)';
  var RELAY_OK_MS = 30 * 60 * 1000;      // 命中缓存半小时：同一首歌重播不再搜
  // 3.4.4：地址是会坏的——酷我/QQ 这类 CDN 对签名、UA、风控很敏感，同一条链接
  // 上一分钟能播、下一分钟就 410。缓存只管「这条录音认出来了」，不管地址还活不活：
  // 超过这个年纪就从缓存里拿出来当场叩一次，叩死就重取（宿主切音质最常撞上这条）。
  // 定 6 秒：预取→真播（0~2 秒内两次要同一条）不重复叩，而真机上「拿到地址 9 秒后切音质」
  // 这种就一定落在重叩这边，死链当场被抓住。
  var RELAY_REPROBE_MS = 60 * 1000;    // 4.6.3：刚取到的地址 60 秒内直接信，别为一次重播再往返
  var RELAY_MISS_MS = 5 * 60 * 1000;     // 没搜到只记 5 分钟，别把偶然的失败锁死
  // 4.7.6：失败要分两种。真「各源都搜不到这条录音」是事实，记 5 分钟合理；
  // 但「有候选、只是这次一条地址都没拿到」多半是通道抽风（超时/风控/换网），
  // 锁 5 分钟等于宿主一重试就 0 秒返回失败，歌就这一段时间都听不成了。这种只记 60 秒。
  var RELAY_SOFT_MISS_MS = 60 * 1000;
  // 1.3.9 提速：宿主明明给了 30 秒，我们也别真用满。搜索整段压 4.2 秒、取流压 4 秒，
  // 拿不到就交回宿主换源——干等 12 秒比「没有」更让人以为卡死。
  var RELAY_SEARCH_BUDGET_MS = 4200;
  var RELAY_STREAM_BUDGET_MS = 4000;
  function relaySleep(ms) {
    return new Promise(function (r) { try { setTimeout(r, ms); } catch (e) { r(); } });
  }
  /** 4.6.3：缓存满了别整锅倒掉。以前是「超过上限就整个清空」，长播一轮之后
   *  所有候选、所有验过活的地址全没了，下一首又要从零搜一遍。
   *  现在按「最久没用」淘汰掉多出来的那几条，留低水位，省得每次插入都排序。 */
  // 4.9.4：几个「只往里写、从来不删」的小缓存（专辑试听、音质、头像、评分、资料库对照表）
  // 在长时间浏览里会一直长——JSContext 是整场会话常驻的，等于慢慢吃内存。给它们封顶，
  // 按写入时间淘汰最旧的，30 秒最多扫一次，别让清理本身成为负担。
  var smallTrimAt = 0;
  function trimSmallCaches() {
    var now = Date.now();
    if (now - smallTrimAt < 30000) return;
    smallTrimAt = now;
    try { relayLruTrim(previewCache, 300); } catch (eT1) { }
    try { relayLruTrim(qualityCache, 400); } catch (eT2) { }
    try { relayLruTrim(avatarCache, 240); } catch (eT3) { }
    try { relayLruTrim(countCache, 1500); } catch (eT4) { }
    try { relayLruTrim(ratingCache, 2000); } catch (eT5) { }
    try { relayLruTrim(libLibCache, 1200); } catch (eT6) { }
    // 4.9.7：relayHiCache 以前只在再次命中同一首时才清过期条目，播过大量不同歌曲后
    // 失效的 24bit 条目会一直挂在内存里。先扫掉过期的，再按 LRU 封顶，与落盘上限对齐。
    try {
      for (var hk in relayHiCache) {
        if (!Object.prototype.hasOwnProperty.call(relayHiCache, hk)) continue;
        if (now - ((relayHiCache[hk] && relayHiCache[hk].at) || 0) >= RELAY_OK_MS) delete relayHiCache[hk];
      }
      relayLruTrim(relayHiCache, 160);
    } catch (eT7) { }
    // 4.9.7：负缓存/跨区标题记忆都有 TTL，但以前只在再次命中同一首时才被动清，
    // 长期运行会残留过期条目。这里按各自 TTL 主动扫掉，30 秒一次、每条只做一次时间比较。
    try {
      var sweepTs = function (map, ttl) {
        for (var mk in map) {
          if (!Object.prototype.hasOwnProperty.call(map, mk)) continue;
          var mv = map[mk], at = (mv && typeof mv === 'object') ? mv.at : mv;
          if (now - (at || 0) >= ttl) delete map[mk];
        }
      };
      sweepTs(qsMiss, QS_MISS_MS);
      sweepTs(amllMiss, AMLL_MISS_MS);
      sweepTs(amllBad, AMLL_BAD_MS);
      sweepTs(lrcRedMiss, LRCRED_MISS_MS);
      sweepTs(relayTitleMemo, 30 * 60 * 1000);
      // artMissLogged 只用于防重复日志、无 TTL，按条目数封顶即可
      var amk = Object.keys(artMissLogged);
      if (amk.length > 400) for (var ai = 0; ai < amk.length - 400; ai++) delete artMissLogged[amk[ai]];
    } catch (eT8) { }
  }

  function relayLruTrim(map, cap) {
    var keys = [], i;
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) keys.push(k);
    if (keys.length <= cap) return 0;
    keys.sort(function (a, b) {
      var av = (map[a] && (map[a].urlAt || map[a].at || 0)) || 0;
      var bv = (map[b] && (map[b].urlAt || map[b].at || 0)) || 0;
      return av - bv;
    });
    var drop = keys.length - cap;
    for (i = 0; i < drop; i++) { try { delete map[keys[i]]; } catch (eD) { } }
    return drop;
  }
  var relayCache = {};
  var relayCacheCount = 0;
  // 2.9.8：同一首曲的 24bit 地址单独记一份。「无损 / 母带」两个档位要的是同一条流，
  // 换档时直接拿这条，不用再走一遍搜索 + 四条通道（真机上这是 1~2 秒的等待）。
  var relayHiCache = {};
  // 2.9.8：搜索结果与档位无关，按「曲目 id」单独缓存 10 分钟。换 320k↔无损、或者
  // 30 分钟后再播同一首时，不用再问四个平台要一遍候选（真机 100~250ms，外区能到 800ms）。
  var relayRankCache = {};
  var RELAY_RANK_MS = 10 * 60 * 1000;
  // ---- 4.6.6：验过的地址落盘 ------------------------------------------------
  // 以前这些地址只活在内存里，插件一退出（或被杀）就全没了：同一首歌重播要先搜一轮
  // 候选、再挑、再验活，冷启动第一首 3~4 秒才出声。现在把「验活成功过的地址」按
  // 曲目|档位存进 storage，重启后第一首也能直接命中。只存有地址的（没搜到的不存，
  // 那种结论活 5 分钟就没意义）；超过 RELAY_OK_MS 的一律不落、读了也不用。
  var RELAY_DISK_KEY = 'relay_url_disk';
  // 4.6.8：120 → 300。内存里本来就留 400 条，落盘只留 120 条等于「重启后大半命中不了」，
  // 而一条记录就一个 key + 一条地址，300 条 JSON 也就 40KB 上下。
  var RELAY_DISK_CAP = 300;
  var relayDiskLoaded = false;
  var relayDiskDirty = false;
  var relayDiskTimer = null;
  // 4.6.6：日志降噪用的两个账本——这轮哪几家「给了地址但没验过」、跳过了几条只给片段的候选。
  var lxUnverified = {};
  var relayShortSkip = 0;
  var relayDeadStatus = 0;   // 3.4.4：最近一次验链被判死时的 HTTP 状态（0 = 没连上）
  var relayAskAt = {};       // 3.4.4：曲目|档位 → 上次被要地址的时间（宿主重试/切档的判据）
  var relayAskCount = 0;
  var altDemote = '';        // 3.4.4：这一轮排到最后的通道（上一条地址就是它给的，且已经死了）
  // 4.6.3：通道健康度。某个内置源连续三次「网络层就没通」（超时 / 连不上 / DNS 挂），
  // 十有八九是它自己的域名出了问题——留它在链路表里，每首歌都要白等一轮超时。
  // 冷却期内不再问它；只要它给过一次地址就立刻恢复。
  // 只记「网络层」的账：「这一首没有」「只给了片段」是曲目的锅，不算这个源的锅。
  var LX_NET_ERR = /超时|连不上|timeout|network|ECONN|ENOTFOUND|EAI_AGAIN|socket|连接/i;
  var LX_COOL_FAILS = 3;
  var LX_COOL_MS = 10 * 60 * 1000;
  // 4.7.2：健康度和「通道账本」合成同一张表，键都是「平台:通道」。
  // 以前两张表各记一套：冷却只看通道名、到期就重问；账本却还记着它「从没成功过」，
  // 结果冷却一到期又被账本挡在门外——死路永远没机会翻身。现在一张表：
  //   { ok, fail, ms }   出地址的次数 / 失败笔数 / 实测耗时（排序与死路判断看这三个）
  //   { nf, until, why } 连续网络失败次数 / 冷却截止时间 / 最后一次原因
  //   { at }             最后一次尝试时间（死路也留一条 30 分钟后重试的口子）
  var lxHealth = {};
  var relayPicked = {};      // AM id → 本次接力命中的候选，歌词接力复用同一条录音
  var relayPickedCount = 0;

  function relayHeader(resp, name) {
    try {
      if (resp && resp.headers && typeof resp.headers.get === 'function') {
        var v = resp.headers.get(name);
        if (v) return String(v);
      }
    } catch (e) {}
    try {
      if (resp && resp.headers && resp.headers[name]) return String(resp.headers[name]);
    } catch (e) {}
    return '';
  }

  /** 网易云接口固定头（cloudsearch / player-url / lyric 三处共用，别再各写一遍） */
  var NETEASE_HEADERS = {
    'User-Agent': RELAY_UA_IOS,
    'Referer': 'https://music.163.com/',
    'Cookie': 'os=ios; appver=8.10.90',
  };

  /** 5.6.0：把宿主的响应头摊成小写字典交给内置源。
   *  以前 lxHostRequest 一律回 headers: {}，于是「栖弦」这类靠 Range 探体积判真假的脚本
   *  在无损档上永远「测不出体积」→ 全部候选被踢 → 8 秒超时后报没地址。 */
  function relayHeaders(resp) {
    var out = {};
    try {
      var h = resp && resp.headers;
      if (!h) return out;
      if (typeof h.forEach === 'function') {
        h.forEach(function (v, k) { out[String(k || '').toLowerCase()] = String(v == null ? '' : v); });
      } else if (typeof h === 'object') {
        for (var k in h) {
          if (Object.prototype.hasOwnProperty.call(h, k)) out[String(k).toLowerCase()] = String(h[k] == null ? '' : h[k]);
        }
      }
    } catch (eH) { }
    return out;
  }

  async function relayFetch(url, opts) {
    var o = opts || {};
    var headers = {
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    };
    for (var k in (o.headers || {})) {
      if (Object.prototype.hasOwnProperty.call(o.headers, k)) headers[k] = o.headers[k];
    }
    var init = { method: o.method || 'GET', headers: headers, timeout: o.timeout || 9000 };
    if (o.redirect) init.redirect = o.redirect;
    if (o.body) init.body = o.body;
    var budget = init.timeout;
    // 4.9.7：辅助验链请求（HEAD/Range 探活）在整首额度见底时不再发出，避免实际请求数
    // 突破软预算。核心取流请求不受限；探活跳过会让调用方走 unverified 放行的安全降级。
    if (o.aux) {
      try { if (relayLeftReq() <= 2) return { status: 0, ok: false, json: null, text: '', location: '', error: new Error('aux skipped') }; } catch (eA) { }
    }
    relayReqN++;
    // 4.9.8：跨 resolve 全局在途信号量。aux 满了直接跳过；核心请求排队等 slot（最多等到本请求超时）。
    var gotSlot = await relaySlotAcquire(!!o.aux, Math.min(2000, budget));
    if (!gotSlot) return { status: 0, ok: false, json: null, text: '', location: '', error: new Error('aux skipped') };
    try {
      var resp;
      try {
        var request = coda.net.fetch(url, init);
        // 宿主不一定认 init.timeout，风控挂起时能一直不返回；自己兜一层
        if (typeof setTimeout === 'function') {
          resp = await Promise.race([
            request,
            new Promise(function (_, reject) {
              setTimeout(function () { reject(new Error('relay timeout ' + budget + 'ms')); }, budget);
            }),
          ]);
        } else {
          resp = await request;
        }
      } catch (e) {
        return { status: 0, ok: false, json: null, text: '', location: '', error: e };
      }
      // 3.4.9：音频整轨要按字节拿（B站音轨要本地重封装成 ADTS），这条路不能走 text()
      if (o.binary) {
        var bin = new Uint8Array(0);
        try {
          var got = await resp.bytes();
          if (got) bin = (got instanceof Uint8Array) ? got : new Uint8Array(got);
        } catch (eB1) {
          try {
            var ab = await resp.arrayBuffer();
            if (ab) bin = new Uint8Array(ab);
          } catch (eB2) { }
        }
        return {
          status: (resp && resp.status) || 0,
          ok: !!(resp && resp.ok),
          json: null,
          text: '',
          bytes: bin,
          headers: relayHeaders(resp),
          location: relayHeader(resp, 'location'),
          length: relayHeader(resp, 'content-length'),
          range: relayHeader(resp, 'content-range'),
        };
      }
      var text = '';
      try { text = (await resp.text()) || ''; } catch (e) {}
      var json = null;
      try { json = text ? JSON.parse(text) : null; } catch (e) {}
      return {
        status: (resp && resp.status) || 0,
        ok: !!(resp && resp.ok),
        json: json,
        text: text,
        headers: relayHeaders(resp),
        location: relayHeader(resp, 'location'),
        length: relayHeader(resp, 'content-length'),
        // 3.4.7：分段请求要拿"整条多长"（content-range: bytes 0-1023/6713375），
        // 光有 content-length 只是这一段的 1024，反算不出码率。
        range: relayHeader(resp, 'content-range'),
      };
    } finally {
      relaySlotRelease();
    }
  }

  // 比较用的标题键：全角转半角、去括号内容、去版本词、去标点空白、小写。
  // AM 的标题常带 "(Live)"、"[Remastered]"、" - Single Version"，别的平台不带，
  // 直接比字符串一定对不上。
  var RELAY_VERSION_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|edit|mono|stereo|remix|dj版|伴奏|纯音乐|现场|翻自|重制|混音|版)/i;

  // 带重音的拉丁字母（Café / Señor / Björk）去掉音标再比，不然「Café」和「Cafe」永远不等
  function relayFoldDiacritics(text) {
    var s = String(text || '');
    if (!/[\u00c0-\u024f\u1e00-\u1eff]/.test(s)) return s;
    try {
      if (typeof s.normalize === 'function') {
        return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      }
    } catch (e) { }
    return s;
  }

  function relayWiden(str) {
    return relayFoldDiacritics(String(str || '')
      .replace(/[\uff01-\uff5e]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
      })
      .replace(/\u3000/g, ' '));
  }

  function relayStripVersion(text) {
    var s0 = relayWiden(text);
    // 括号里带版本词的整段去掉；括号里不是版本词的（如电视剧名）也去掉，只留主标题
    s0 = s0.replace(/[（(\[【][^）)\]】]*[）)\]】]/g, ' ');
    // " - Something" 这类副标题（"- Single Version"、"- From ..."）只切版本词
    s0 = s0.replace(/\s*[-–—]\s*[^-–—]*$/g, function (tail) {
      return RELAY_VERSION_RE.test(tail) ? ' ' : tail;
    });
    s0 = s0.replace(/\b(feat|ft)\.?\s+[^,;/]+/ig, ' ');
    return s0;
  }

  // 片假名折叠成平假名：同一条日文歌，AM 写「アイネクライネ」、别处写「あいねくらいね」
  // 的情况很常见，两边直接比字符永远不等。
  function relayKanaFold(text) {
    var s = String(text || '');
    if (!/[\u30a1-\u30f6]/.test(s)) return s;
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      out += (c >= 0x30a1 && c <= 0x30f6) ? String.fromCharCode(c - 0x60) : s.charAt(i);
    }
    return out;
  }

  // 繁简表没覆盖到的日式旧字体（桜 / 髙 / 﨑 这些），跨区同一条目常写成不同字形
  var RELAY_VARIANT_MAP = { '桜': '樱', '髙': '高', '﨑': '崎', '凪': '凪', '神': '神', '邊': '边' };
  function relayVariantFold(text) {
    var s = String(text || '');
    if (!/[桜髙﨑神邊]/.test(s)) return s;
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      out += RELAY_VARIANT_MAP[ch] || ch;
    }
    return out;
  }

  // 一条标题可能有好几个匹配键：原样归一化，和假名折叠后的写法
  // ---- 全球语言：把假名 / 韩文 / 西里尔折成拉丁字母 ----------------------
  // 同一首歌，苹果给「夜に駆ける」，对方平台给「Yoru ni Kakeru」「YORU NI KAKERU」；
  // 韩区给「밤편지」，欧美平台给「Through the Night」。不做这一步，跨区一换就全军覆没。
  var RELAY_ROM_1 = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
    'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
    'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
    'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
    'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
    'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
    'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
    'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
    'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
    'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
    'わ': 'wa', 'ゐ': 'i', 'ゑ': 'e', 'を': 'o', 'ん': 'n', 'ゔ': 'vu',
    'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o',
    'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo', 'ゎ': 'wa', 'ゕ': 'ka', 'ゖ': 'ke',
  };
  var RELAY_ROM_2 = {
    'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo', 'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho',
    'ちゃ': 'cha', 'ちゅ': 'chu', 'ちょ': 'cho', 'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo',
    'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo', 'みゃ': 'mya', 'みゅ': 'myu', 'みょ': 'myo',
    'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo', 'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
    'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo', 'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo',
    'ぴゃ': 'pya', 'ぴゅ': 'pyu', 'ぴょ': 'pyo', 'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo',
    'てぃ': 'ti', 'でぃ': 'di', 'とぅ': 'tu', 'どぅ': 'du', 'うぇ': 'we', 'うぃ': 'wi', 'うぉ': 'wo',
    'ゔぁ': 'va', 'ゔぃ': 'vi', 'ゔぇ': 've', 'ゔぉ': 'vo',
  };
  var RELAY_HANGUL_L = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  var RELAY_HANGUL_V = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  var RELAY_HANGUL_T = ['', 'k', 'k', 'ks', 'n', 'nj', 'nh', 't', 'l', 'lk', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'b', 'bs', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', 'h'];
  var RELAY_CYR = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo', 'ж': 'zh', 'з': 'z',
    'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r',
    'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
  };

  function relayRomanizeKana(text) {
    var t = String(text || '').toLowerCase();
    try { t = relayKanaFold(t); } catch (eK) { }
    var out = '', i = 0;
    while (i < t.length) {
      var two = t.substr(i, 2);
      if (RELAY_ROM_2[two]) { out += RELAY_ROM_2[two]; i += 2; continue; }
      var ch = t.charAt(i);
      if (ch === 'っ') {
        var nx = t.substr(i + 1, 2);
        var nr = RELAY_ROM_2[nx] || RELAY_ROM_1[t.charAt(i + 1)] || '';
        if (nr) out += nr.charAt(0);
        i += 1; continue;
      }
      if (ch === 'ー' || ch === '～') {
        if (out) out += out.charAt(out.length - 1);
        i += 1; continue;
      }
      if (RELAY_ROM_1[ch]) { out += RELAY_ROM_1[ch]; i += 1; continue; }
      out += ch; i += 1;
    }
    return out;
  }

  function relayRomanizeHangul(text) {
    var t = String(text || ''), out = '';
    for (var i = 0; i < t.length; i++) {
      var code = t.charCodeAt(i);
      if (code >= 0xac00 && code <= 0xd7a3) {
        var k = code - 0xac00;
        out += RELAY_HANGUL_L[Math.floor(k / 588)] + RELAY_HANGUL_V[Math.floor((k % 588) / 28)] + RELAY_HANGUL_T[k % 28];
      } else {
        out += t.charAt(i);
      }
    }
    return out;
  }

  function relayRomanizeCyrillic(text) {
    var t = String(text || '').toLowerCase(), out = '';
    for (var i = 0; i < t.length; i++) {
      var ch = t.charAt(i);
      out += (RELAY_CYR[ch] != null ? RELAY_CYR[ch] : ch);
    }
    return out;
  }

  /** 任意语言 → 纯拉丁小写（只用于比对，不用于展示） */
  function relayLatinize(text) {
    var t = relayRomanizeCyrillic(relayRomanizeHangul(relayRomanizeKana(String(text || ''))));
    return t.replace(/[^0-9a-zA-Z]+/g, '').toLowerCase();
  }

  /** 这条曲目可能被对方平台叫成什么名字：原文 / 简体 / 罗马字，跨区标题再由调用方补 */
  function relayTitleVariants(title) {
    var out = [], seen = {};
    var add = function (t) {
      var v = String(t || '').trim();
      if (!v) return;
      var k = relayKeys(v).join('|');
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push(v);
    };
    add(title);
    add(relayToSimplified(title));
    add(relayLatinize(title) ? relayRomanizeKana(title) : '');
    add(relayRomanizeHangul(title));
    add(relayRomanizeCyrillic(title));
    return out;
  }

  function relayKeys(text) {
    var mk = text === null || text === undefined ? '' : String(text);
    if (RELAY_KEYS_MEM.has(mk)) return RELAY_KEYS_MEM.get(mk);
    return RELAY_KEYS_MEM.set(mk, relayKeysCompute(mk));
  }

  function relayKeysCompute(text) {
    var s0 = relayVariantFold(relayToSimplified(relayStripVersion(text))).toLowerCase();
    var base = s0.replace(/[^0-9a-z\u4e00-\u9fff\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]+/g, '');
    var out = [];
    if (base) out.push(base);
    else {
      // 3.1.2：泰文/阿拉伯/天城文这类「白名单之外」的文字以前会被整条删空，键变成空串，
      // 结果《วาสนา》这类曲子一次搜索都不发就回「没找到同一条录音」（真机日志 0.0s 就是它）。
      // 现在先按放宽的白名单再取一次原文，实在取不到才退回拉丁化。
      var wide = s0.replace(/[^0-9a-z\u4e00-\u9fff\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0900-\u097f\u0e00-\u0e7f\u10a0-\u10ff]+/g, '');
      if (wide && wide.length >= 2) base = wide;
      if (base) out.push(base);
      else {
        // 整条标题都是拉丁化才认得的文字（西里尔/希腊）：直接拉丁化成键
        var only = relayLatinize(s0);
        if (only && only.length >= 3) out.push(only);
      }
    }
    var folded = relayKanaFold(base);
    if (folded && folded !== base && out.indexOf(folded) < 0) out.push(folded);
    // 假名/韩文/西里尔再折一层拉丁字母：「ミッドナイト」与「Middonaito」能对上。
    // 带汉字的标题不折（汉字折不出来，只剩半截假名的键会误伤别的歌）。
    if (!/[\u4e00-\u9fff]/.test(base)) {
      var latin = relayLatinize(base);
      if (latin && latin.length >= 3 && latin !== base && latin !== folded && out.indexOf(latin) < 0) out.push(latin);
    }
    return out;
  }

  function relayTitleKey(text) {
    var keys = relayKeys(text);
    return keys.length ? keys[0] : '';
  }

  /** 两组键比对：相等算 exact，互相包含（各自≥2 字）算 loose，都没有返回 '' */
  function relayKeyHit(mine, theirs) {
    if (!mine || !theirs) return '';
    var loose = '';
    for (var i = 0; i < mine.length; i++) {
      for (var j = 0; j < theirs.length; j++) {
        var a = mine[i], b = theirs[j];
        if (!a || !b) continue;
        if (a === b) return 'exact';
        if (a.length >= 2 && b.length >= 2 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) loose = 'loose';
      }
    }
    return loose;
  }

  function relayVersionTag(text) {
    var mk = text === null || text === undefined ? '' : String(text);
    if (RELAY_VER_MEM.has(mk)) return RELAY_VER_MEM.get(mk);
    return RELAY_VER_MEM.set(mk, relayVersionTagCompute(mk));
  }

  function relayVersionTagCompute(text) {
    var s0 = relayToSimplified(relayWiden(text));
    if (/(伴奏|纯音乐|消音|instrumental|\binst\.?\b|karaoke|インスト|カラオケ|오프\s*보컬|반주|\bmr\b|伴唱)/i.test(s0)) return 'instrumental';
    // 变速/加速/降速/8D 这类「歌名一样但根本不是同一条录音」的版本，权重比现场版更狠：
    // 时长对得上也不算同一条录音。
    if (/(sped\s*up|slowed|nightcore|\b8d\b|加速|降速|变速|倍速|\b\d(\.\d)?x\b)/i.test(s0)) return 'spedup';
    if (/(live|现场|演唱会|ライブ|라이브|unplugged)/i.test(s0)) return 'live';
    if (/(remix|dj版|混音|リミックス|리믹스|mashup|串烧|medley|megamix)/i.test(s0)) return 'remix';
    if (/(demo|小样)/i.test(s0)) return 'demo';
    if (/(tv\s*(size|ver)|tv\s*サイズ|动画版|動畫版|short\s*ver)/i.test(s0)) return 'tvsize';
    if (/(acoustic|不插电|アコースティック|어쿠스틱)/i.test(s0)) return 'acoustic';
    if (/(remaster|重制|リマスター|리마스터)/i.test(s0)) return 'remaster';
    return '';
  }

  /**
   * 同一个团在不同区服、不同平台会用各自的写法：BTS / 방탄소년단 / 防弹少年团，
   * BLACKPINK / 블랙핑크 / 粉墨……歌名对得上、歌手却永远比不中。这里把常见的
   * 中/日/韩/英写法折到同一个键上；表外的一律原样比，不会因为没登记就乱认。
   */
  var RELAY_ARTIST_ALIAS = {
    'bts': 'bts', '방탄소년단': 'bts', '防弹少年团': 'bts', '防彈少年團': 'bts',
    'blackpink': 'blackpink', '블랙핑크': 'blackpink', '粉墨': 'blackpink',
    'twice': 'twice', '트와이스': 'twice', '兔瓦斯': 'twice',
    'exo': 'exo', '엑소': 'exo',
    'snsd': 'snsd', 'girlsgeneration': 'snsd', '소녀시대': 'snsd', '少女时代': 'snsd', '少女時代': 'snsd',
    'ive': 'ive', '아이브': 'ive',
    'newjeans': 'newjeans', '뉴진스': 'newjeans',
    'aespa': 'aespa', '에스파': 'aespa',
    'seventeen': 'seventeen', '세븐틴': 'seventeen',
    'straykids': 'straykids', '스트레이키즈': 'straykids',
    'itzy': 'itzy', '있지': 'itzy',
    'redvelvet': 'redvelvet', '레드벨벳': 'redvelvet',
    'txt': 'tomorrowxtogether', 'tomorrowxtogether': 'tomorrowxtogether', '투모로우바이투게더': 'tomorrowxtogether',
    'yoasobi': 'yoasobi', 'ヨアソビ': 'yoasobi',
    'yorushika': 'yorushika', 'ヨルシカ': 'yorushika',
    'kenshiyonezu': 'kenshiyonezu', '米津玄师': 'kenshiyonezu', '米津玄師': 'kenshiyonezu',
    'akmu': 'akmu', '악뮤': 'akmu', '乐童音乐家': 'akmu', '樂童音樂家': 'akmu',
    'iu': 'iu', '아이유': 'iu', '李知恩': 'iu',
    'leeh': 'leehi', 'leehi': 'leehi', '이하이': 'leehi', '李遐怡': 'leehi',
    'taeyeon': 'taeyeon', '태연': 'taeyeon', '泰妍': 'taeyeon',
    'jannabi': 'jannabi', '잔나비': 'jannabi',
    'hyukoh': 'hyukoh', '혁오': 'hyukoh',
    '10cm': '10cm', '십센치': '10cm',
    'bolbbalgan4': 'bol4', 'bol4': 'bol4', '볼빨간사춘기': 'bol4', '脸红的思春期': 'bol4',
    'gidle': 'gidle', 'idle': 'gidle', '여자아이들': 'gidle',
    // 华语歌手：本名 / 英文名两套写法（对方平台只写其中一种时靠这张表对上）
    '周杰伦': 'jaychou', 'jaychou': 'jaychou',
    '林俊杰': 'jjlin', 'jjlin': 'jjlin',
    '陈奕迅': 'easonchan', 'easonchan': 'easonchan',
    '五月天': 'mayday', 'mayday': 'mayday',
    '孙燕姿': 'stefaniesun', 'stefaniesun': 'stefaniesun',
    '王力宏': 'leehomwang', 'leehomwang': 'leehomwang', 'leehom': 'leehomwang',
    '蔡依林': 'jolintsai', 'jolintsai': 'jolintsai',
    '田馥甄': 'hebetien', 'hebetien': 'hebetien',
    '张惠妹': 'amei', 'amei': 'amei',
    '张学友': 'jackycheung', 'jackycheung': 'jackycheung',
    '刘德华': 'andylau', 'andylau': 'andylau',
    '王菲': 'fayewong', 'fayewong': 'fayewong',
    '张国荣': 'lesliecheung', 'lesliecheung': 'lesliecheung',
    '谭咏麟': 'alantam', 'alantam': 'alantam',
    '杨千嬅': 'miriamyeung', 'miriamyeung': 'miriamyeung',
    '容祖儿': 'joeyyung', 'joeyyung': 'joeyyung',
    '谢安琪': 'kaytse', 'kaytse': 'kaytse',
    '薛之谦': 'jokerxue', 'jokerxue': 'jokerxue',
    '李荣浩': 'lironghao', 'lironghao': 'lironghao',
    '毛不易': 'maobuyi', 'maobuyi': 'maobuyi',
    '华晨宇': 'huachenyu', 'huachenyu': 'huachenyu',
    '汪苏泷': 'silencewang', 'silencewang': 'silencewang',
    '张杰': 'jasonzhang', 'jasonzhang': 'jasonzhang',
    '周深': 'zhoushen', 'zhoushen': 'zhoushen',
    '梁静茹': 'fishleong', 'fishleong': 'fishleong',
    '陶喆': 'davidtao', 'davidtao': 'davidtao',
    '方大同': 'khalilfong', 'khalilfong': 'khalilfong',
    '林宥嘉': 'yogalin', 'yogalin': 'yogalin',
    '萧敬腾': 'jamhsiao', 'jamhsiao': 'jamhsiao',
    '许嵩': 'vae', 'vae': 'vae',
    '苏打绿': 'sodagreen', 'sodagreen': 'sodagreen',
    '陈绮贞': 'cheerchen', 'cheerchen': 'cheerchen',
    '莫文蔚': 'karenmok', 'karenmok': 'karenmok',
    '黎明': 'leonlai', 'leonlai': 'leonlai',
    '郭富城': 'aaronkwok', 'aaronkwok': 'aaronkwok',
    '李克勤': 'hackenlee', 'hackenlee': 'hackenlee',
    '古巨基': 'leoku', 'leoku': 'leoku',
    '郑秀文': 'sammicheng', 'sammicheng': 'sammicheng',
    '杨宗纬': 'askayang', 'askayang': 'askayang',
    '徐佳莹': 'lalahsu', 'lalahsu': 'lalahsu',
    '魏如萱': 'waawei', 'waawei': 'waawei',
    '卢广仲': 'crowdlu', 'crowdlu': 'crowdlu',
    '韦礼安': 'weibird', 'weibird': 'weibird',
    '岑宁儿': 'yoyosham', 'yoyosham': 'yoyosham',
    '卫兰': 'janicevidal', 'janicevidal': 'janicevidal',
    '侧田': 'justinlo', 'justinlo': 'justinlo',
    '张敬轩': 'hinscheung', 'hinscheung': 'hinscheung',
    '谢霆锋': 'nicholastse', 'nicholastse': 'nicholastse',
    '伍佰': 'wubai', 'wubai': 'wubai',
    '李宗盛': 'jonathanlee', 'jonathanlee': 'jonathanlee',
    '罗大佑': 'lotayu', 'lotayu': 'lotayu',
    '朴树': 'pushu', 'pushu': 'pushu',
    '那英': 'naying', 'naying': 'naying',
    '李健': 'lijian', 'lijian': 'lijian',
    '张信哲': 'jeffchang', 'jeffchang': 'jeffchang',
    '齐秦': 'chychin', 'chychin': 'chychin',
    '萧亚轩': 'elvahsiao', 'elvahsiao': 'elvahsiao',
    '动力火车': 'powerstation', 'powerstation': 'powerstation',
    '邓紫棋': 'gem', 'gem': 'gem',
    // 日文歌手：假名 / 汉字 / 罗马字三套写法
    '宇多田光': 'utadahikaru', '宇多田ヒカル': 'utadahikaru', 'utadahikaru': 'utadahikaru',
    'あいみょん': 'aimyon', 'aimyon': 'aimyon',
    '藤井风': 'fujiikaze', '藤井風': 'fujiikaze', 'fujiikaze': 'fujiikaze',
    '星野源': 'genhoshino', 'genhoshino': 'genhoshino',
    '椎名林檎': 'sheenaringo', 'sheenaringo': 'sheenaringo',
    '东京事变': 'tokyojihen', 'tokyojihen': 'tokyojihen',
    '中岛美嘉': 'mikanakashima', 'mikanakashima': 'mikanakashima',
  };

  /** 一个艺人名 → 若干匹配键：整串、纯中文、纯拉丁各一份。
   *  AM 常写「周杰伦 Jay Chou」「G.E.M. 邓紫棋」，对方平台只写其中一种；
   *  只留整串键时包含关系不到六成，会被判成「不是同一个人」而整首放弃。 */
  function relayArtistPartKeys(part) {
    var base = relayVariantFold(relayToSimplified(relayWiden(part)))
      .toLowerCase()
      .replace(/[^0-9a-z\u4e00-\u9fff\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]+/g, '');
    var keys = [];
    if (!base) return keys;
    keys.push(base);
    var cjk = (base.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u3131-\u318e\u1100-\u11ff]+/g) || []).join('');
    var lat = (base.match(/[0-9a-z]+/g) || []).join('');
    if (cjk && lat) {
      if (keys.indexOf(cjk) < 0) keys.push(cjk);
      if (keys.indexOf(lat) < 0) keys.push(lat);
    }
    return keys;
  }

  // 「周杰伦&袁咏琳」「A / B」「A feat. B」这类写法拆成单个艺人，否则整串对不上
  var RELAY_ARTIST_SPLIT_RE = /\s*(?:&|\+|／|\/|×|✕|、|,|，|;|；|\b(?:feat|ft|featuring)\.?\b|\bwith\b)\s*/i;

  /** 真正的「几个人」：一个中英混写的名字会产出多个匹配键，但只算一个人。
   *  「候选比本尊多两个以上艺人」这类判断必须按人数，否则会被多出来的键骗到。 */
  function relayArtistCount(names) {
    var c = 0;
    for (var i = 0; i < (names || []).length; i++) {
      var parts = relayWiden(names[i]).split(RELAY_ARTIST_SPLIT_RE);
      for (var j = 0; j < parts.length; j++) {
        if (relayArtistPartKeys(parts[j]).length) c++;
      }
    }
    return c;
  }

  function relayArtistKeys(names) {
    var mk = (names && names.length) ? names.join('\u0001') : '';
    if (RELAY_ARTIST_MEM.has(mk)) return RELAY_ARTIST_MEM.get(mk);
    return RELAY_ARTIST_MEM.set(mk, relayArtistKeysCompute(names));
  }

  function relayArtistKeysCompute(names) {
    var out = [];
    for (var i = 0; i < (names || []).length; i++) {
      var parts = relayWiden(names[i]).split(RELAY_ARTIST_SPLIT_RE);
      for (var j = 0; j < parts.length; j++) {
        var keys = relayArtistPartKeys(parts[j]);
        for (var k = 0; k < keys.length; k++) {
          var n = RELAY_ARTIST_ALIAS[keys[k]] || keys[k];
          if (n && out.indexOf(n) < 0) out.push(n);
        }
      }
    }
    return out;
  }

  /** 艺人比对：完全相等，或一方完整包含另一方且占了六成以上长度
   *  （「田馥甄的小迷妹」含「田馥甄」只占 43%，是翻唱号，不能算） */
  function relayArtistHit(mine, theirs) {
    for (var i = 0; i < mine.length; i++) {
      for (var j = 0; j < theirs.length; j++) {
        var a = mine[i];
        var b = theirs[j];
        if (!a || !b) continue;
        if (a === b) return true;
        if (a.length >= 2 && b.indexOf(a) >= 0 && a.length / b.length >= 0.6) return true;
        if (b.length >= 2 && a.indexOf(b) >= 0 && b.length / a.length >= 0.6) return true;
      }
    }
    return false;
  }

  /** 别名键 → 对方平台更常用的写法（用于补一轮搜索词）。
   *  AM 写「Jay Chou」时，网易/咪咕里只有「周杰伦」；不补这一轮，搜回来的
   *  候选全是同名别人唱的，只会被判成「不是同一个人」。 */
  var RELAY_ARTIST_QUERY_ALIAS = {
    jaychou: '周杰伦', jjlin: '林俊杰', easonchan: '陈奕迅', mayday: '五月天',
    stefaniesun: '孙燕姿', leehomwang: '王力宏', jolintsai: '蔡依林', hebetien: '田馥甄',
    amei: '张惠妹', jackycheung: '张学友', andylau: '刘德华', fayewong: '王菲',
    lesliecheung: '张国荣', alantam: '谭咏麟', miriamyeung: '杨千嬅', joeyyung: '容祖儿',
    kaytse: '谢安琪', jokerxue: '薛之谦', lironghao: '李荣浩', maobuyi: '毛不易',
    huachenyu: '华晨宇', silencewang: '汪苏泷', jasonzhang: '张杰', zhoushen: '周深',
    fishleong: '梁静茹', davidtao: '陶喆', khalilfong: '方大同', yogalin: '林宥嘉',
    jamhsiao: '萧敬腾', sodagreen: '苏打绿', cheerchen: '陈绮贞', karenmok: '莫文蔚',
    leonlai: '黎明', aaronkwok: '郭富城', hackenlee: '李克勤', leoku: '古巨基',
    sammicheng: '郑秀文', askayang: '杨宗纬', lalahsu: '徐佳莹', waawei: '魏如萱',
    crowdlu: '卢广仲', weibird: '韦礼安', yoyosham: '岑宁儿', janicevidal: '卫兰',
    justinlo: '侧田', hinscheung: '张敬轩', nicholastse: '谢霆锋', wubai: '伍佰',
    jonathanlee: '李宗盛', lotayu: '罗大佑', pushu: '朴树', naying: '那英',
    lijian: '李健', jeffchang: '张信哲', chychin: '齐秦', elvahsiao: '萧亚轩',
    powerstation: '动力火车', gem: '邓紫棋', vae: '许嵩',
    utadahikaru: '宇多田ヒカル', aimyon: 'あいみょん', fujiikaze: '藤井風',
    genhoshino: '星野源', sheenaringo: '椎名林檎', tokyojihen: '東京事変',
    mikanakashima: '中島美嘉',
    bts: '防弹少年团', blackpink: 'BLACKPINK', twice: 'TWICE', exo: 'EXO',
    snsd: '少女时代', newjeans: 'NewJeans', aespa: 'aespa', seventeen: 'SEVENTEEN',
    straykids: 'Stray Kids', itzy: 'ITZY', redvelvet: 'Red Velvet',
  };

  /** AM 侧艺人（可能是英文/罗马字）→ 对方平台更可能命中的写法；给不出返回 '' */
  function relayArtistQueryAlias(primary) {
    var name = String(primary || '');
    if (!name) return '';
    // 本身已经是中文/日文写法：不需要再补一轮
    if (/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(name)) return '';
    var keys = relayArtistKeys([name]);
    for (var i = 0; i < keys.length; i++) {
      var alt = RELAY_ARTIST_QUERY_ALIAS[keys[i]];
      if (alt && alt.toLowerCase() !== name.toLowerCase()) return alt;
    }
    return '';
  }

  function relayMs(value) {
    // 4.6.7：别的平台交进来的曲目，时长不一定是数字——「4:05」「1:02:03」这种写法
    // 是常态。以前只 Number() 一下就成了 0，等于「这条歌没有时长」，既进不了
    // 「歌名完全相同 + 时长 2.5 秒内」那一档，也拿不到时长加减分。
    if (typeof value === 'string') {
      var hmS = value.trim();
      var hm = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(hmS);
      if (hm) {
        var h1 = Number(hm[1]), m1 = Number(hm[2]);
        var secs = hm[3] == null ? (h1 * 60 + m1) : (h1 * 3600 + m1 * 60 + Number(hm[3]));
        return secs > 0 ? secs * 1000 : 0;
      }
    }
    var n = Number(value);
    if (!n || n < 0) return 0;
    return n < 10000 ? Math.round(n * 1000) : Math.round(n);   // 咪咕给秒，网易云给毫秒
  }

  /** 4.6.7：曲目指纹（标题键 + 署名键）。聚合模式下宿主里各平台的曲目共用同一份
   *  缓存，缓存键以前只有 id：别的平台的数字 id 一旦撞上 Apple 的 catalog id，
   *  就会把 A 歌的地址递给 B 歌，而且还会落盘、还能活半小时。 */
  function relayItemFp(item) {
    if (!item) return '';
    var t = String(item.title || '');
    if (!t) return '';
    var ars = [], list = item.artists || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name) ars.push(String(list[i].name));
      else if (typeof list[i] === 'string') ars.push(list[i]);
    }
    var s = relayKeys(t).join('/') + '|' + relayArtistKeys(ars).join('/');
    var h = 5381;
    for (var j = 0; j < s.length; j++) h = ((h * 33) ^ s.charCodeAt(j)) >>> 0;
    return h.toString(36);
  }

  /** 缓存 / 接力候选 / 歌词共用的曲目键：有 id 就 id+指纹，没 id 就用指纹顶上 */
  // 5.0.2：取流在途合并 / 短记忆（同一首歌宿主会并行问两路，别跑两遍）
  var RELAY_ASK_INFLIGHT = Object.create(null);
  var RELAY_ASK_MEMO = Object.create(null);
  var RELAY_ASK_OK_MS = 20 * 1000;
  var RELAY_ASK_ERR_MS = 15 * 1000;

  function relayItemKey(item) {
    var k = keyOf(item);
    var fp = relayItemFp(item);
    if (!k) return fp ? ('#' + fp) : '';
    return fp ? (k + '|' + fp) : k;
  }

  /** 4.6.7：这条曲目是 AM 自己的曲库条目吗？跨区标题必须拿 Apple 的 catalog id 或
   *  ISRC 才查得到；别的平台交进来的曲目（id 是 uuid / 哈希，两条都没有）问一轮
   *  必然是空，白白多一次请求，外文曲目还要白等 450ms。判据保守：现在能查出东西的
   *  一律照旧查，只掐掉「根本不可能查出东西」的那一类。 */
  function relayAmOwned(item) {
    if (!item) return false;
    if (catalogIdOf(item)) return true;
    if (String(item.isrc || (item.data && item.data.isrc) || '').trim()) return true;
    // 4.9.9：明确标注了别的平台来源（qishui/kuwo/migu/netease/qq…）的条目，其 id 是
    // 该平台自己的 id（汽水是 19 位长数字），当成 Apple catalog id 去查只会各区全 404、
    // 白白发一轮请求。这类条目只有在带 ISRC 或 data.catalogId 时才查得到（上面已拦截）。
    var pfOwned = String(item.platform || (item.data && item.data.platform) || '').toLowerCase();
    if (pfOwned && pfOwned !== 'applemusic') return false;
    var raw = String(item.id || (item.data && (item.data.id || item.data.libraryId)) || '').trim();
    // 宿主的 id 有 a.123 / i.123 / t123 / 纯数字几种写法；剥掉前缀后必须是「一串数字」
    // 才算 Apple 的曲目 id。uuid、netease_song_abc 这种一律不当（它们本来也查不出来）。
    var bare = raw.replace(/^[a-z]{1,2}\./i, '');
    return /^\d{6,}$/.test(bare);
  }

  /** 第一轮搜索词：歌名 + 主署名 / 裸歌名。relayRanked 与汽水补搜共用一份。 */
  function relayBaseQueries(want, item) {
    var primary = '';
    var ars = (item && item.artists) || [];
    for (var i = 0; i < ars.length; i++) {
      var a = ars[i];
      if (a && a.name) { primary = a.name; break; }
      if (typeof a === 'string' && a) { primary = a; break; }
    }
    var bare = relayToSimplified(relayStripVersion(want.title)).replace(/\s+/g, ' ').trim();
    var queries = [];
    if (primary) queries.push(bare + ' ' + relayToSimplified(primary));
    if (bare && queries.indexOf(bare) < 0) queries.push(bare);
    if (!queries.length) queries.push(want.title);
    return { queries: queries, bare: bare, primary: primary };
  }

  // 4.6.8：连续切歌保护。一首歌的请求量是「搜索 4~5 家 × 1~2 条查询 + 4 条候选 ×
  // 5~6 条通道」，连着切三首就是百来个请求，最容易被源限速——真机表现是「突然连着
  // 几首都取不到地址」。10 秒内第 3 首起自动降档：候选 2 条、每家只问 2 条通道。
  var relayRecentAsk = [];     // 4.7.3：{ t, bad, ms }——不只是「问了几次」，还记这一首顺不顺
  var altFast = false;
  // 4.8.0：取流跑到哪一步了。真机日志里有一类失败是「宿主只等到 1 秒就把这一路收走」，
  // 那时我们的搜索/取流都还没回来，一句日志都没有——事后完全看不出是慢、还是没被调用。
  // 现在把阶段和候选数挂在全局，900ms 还没出地址就先报一句「卡在哪」。
  var relayStage = '';
  var relayCandN = 0;
  // 4.6.8：请求账本。一首歌到底打出去多少个请求，以前只能靠数日志猜；现在每次
  // relayFetch 和每条通道各记一笔，「relay 用时」那行末尾直接写出来，调参有依据。
  var relayReqN = 0;
  // 4.9.8：全局在途信号量。relayReqN 是「单 resolve 软预算」，但快速切歌时多个 resolve 并发，
  // 各自满额会让真实在途请求叠加失控（真机日志疯狂切歌达 500+）。这里加一道跨 resolve 的硬上限：
  // 在途满了，新请求短暂排队等 slot（aux 探活直接跳过），把瞬时并发压平，不影响单首取流。
  var relayInFlight = 0;
  var RELAY_INFLIGHT_MAX = 40;
  var relayWaiters = [];
  function relaySlotBump() {
    relayInFlight++;
  }
  function relaySlotRelease() {
    relayInFlight--;
    var w = relayWaiters.shift();
    if (w) w();
  }
  function relaySlotAcquire(isAux, maxWaitMs) {
    if (relayInFlight < RELAY_INFLIGHT_MAX) { relaySlotBump(); return Promise.resolve(true); }
    if (isAux) return Promise.resolve(false);   // 探活不排队，直接跳过走 unverified 降级
    return new Promise(function (resolve) {
      var done = false, t = null;
      var finish = function () {
        if (done) return; done = true;
        if (t) clearTimeout(t);
        var i = relayWaiters.indexOf(go);
        if (i >= 0) relayWaiters.splice(i, 1);
        relaySlotBump();   // 放行即计数（含超时硬闯），与 finally 的 release 严格配对，避免计数失真
        resolve(true);   // 等不到也放行，避免死锁丢歌（极端情况，信号量此时只起削峰作用）
      };
      var go = function () { finish(); };
      relayWaiters.push(go);
      t = setTimeout(finish, maxWaitMs || 2000);
    });
  }
  // 活跃 resolve 注册表：疯狂切歌（同时 >2 个 resolve）时把最老的标记为陈旧，
  // 让它主动收紧通道、跳过兜底腿和探活，减少被放弃 resolve 的请求；正常 1-2 个不触发。
  var relayActive = [];
  function relayEnter() {
    var token = { stale: false };
    relayActive.push(token);
    for (var i = 0; i + 2 < relayActive.length; i++) relayActive[i].stale = true;
    return token;
  }
  function relayLeave(token) {
    var i = relayActive.indexOf(token);
    if (i >= 0) relayActive.splice(i, 1);
  }
  // 4.7.4：一首歌的请求硬预算。真机日志里有一首打出去 116 个请求——4 条候选 × 6 家通道
  // × 最多 3 轮档位，再加上每条地址 HEAD/GET 各叩一遍。现在先看额度再决定问几家。
  var RELAY_REQ_BUDGET = 64;      // 一首歌最多打出去多少个请求
  var RELAY_REQ_LEG_MIN = 14;     // 剩余额度低于这个数，就不再开第二轮/第三轮档位
  var relayReqB0 = 0;             // 这一首开始时的请求计数（relayResolve 开头记一笔）
  function relayLeftReq() { return RELAY_REQ_BUDGET - (relayReqN - relayReqB0); }
  /** 额度 → 这一轮最多问几家通道（0 表示这轮别再问了） */
  // 4.8.4：收工之后 / 额度见底之后还想开腿的次数（日志里要说清为什么没开）
  var relaySkipN = 0;
  function relayLegAllow() { return relayLeftReq() > 0; }

  function relayJobCap(left, n) {
    if (left <= 0) return 0;
    var cap = left >= 40 ? n : left >= 20 ? 3 : left >= 10 ? 2 : 1;
    return Math.min(n, cap);
  }
  function relayRushNow() {
    var t = Date.now();
    relayRecentAsk.push({ t: t, bad: false, ms: 0 });
    while (relayRecentAsk.length > 8) relayRecentAsk.shift();
    var trouble = 0;
    for (var i = 0; i < relayRecentAsk.length - 1; i++) {
      var r = relayRecentAsk[i];
      if (t - r.t > 10000) continue;
      if (r.bad || r.ms >= 2500) trouble++;
    }
    // 4.7.3：光切得快不算「不顺」。连着切歌、但每一首都在几百毫秒里出了地址，说明通道
    // 一点都不紧张，这时候还砍候选纯属白降命中率——真机上「一直听前奏挑歌」就老落进这一档。
    // 只有最近 10 秒里出过失败、或有哪一首慢到 2.5 秒以上，才算真被限速，才降档。
    if (!trouble) { altFast = false; return false; }
    altFast = true;
    return altFast;
  }

  /** 一首歌收尾时补一笔：出没出地址、花了多久。降档判断只看这一笔，不看切歌次数。 */
  function relayRushMark(ok, ms, since) {
    for (var i = relayRecentAsk.length - 1; i >= 0; i--) {
      var r = relayRecentAsk[i];
      if (!r || r.t < (since || 0)) break;
      if (!r.ms && !r.bad) { r.bad = !ok; r.ms = Math.max(0, Number(ms) || 0); return; }
    }
  }

  /** 候选打分：标题键相等是门票，艺人必须对上；版本不一致只在原版取不到流时降级用 */
  /** 候选的专辑键：provider 层有的直接给了 albumKey，只给字符串的这里现算 */
  /** 5.1.5：一份词表说清「这一条不是本人那条录音」——翻唱/器乐/现场翻玩/鬼畜/
   *  电音改编/节目翻唱/片段。严格档、翻唱兜底档共用同一份，别再各写一套。
   *  真机教训：酷我把《寂寞沙洲冷》的鬼畜版挂成「寂寞沙洲冷 (金坷垃) / 周传雄&CocaCela」，
   *  艺人写着原唱、时长也对，标题括号被 relayStripVersion 剥干净后键完全相等，
   *  于是被当成原版放了出来。词表里加「金坷垃/鬼畜/电音/抖音…」这类标记才挡得住。 */
  var NON_ORIGINAL_RE = /(翻自|翻唱|翻弹|翻录|翻奏|纯钢琴|piano\s*(cover|version)|\bcover\b|cos\s*[:：]|原唱|致敬|tribute|模仿|女声版|男声版|童声|合唱|ソロ|solo\s*ver|钢琴版|吉他版|八音盒|music\s*box|伴奏|纯音乐|消音|instrumental|off\s*vocal|karaoke|混音|remix|\bdj\b|dj版|串烧|medley|megamix|mashup|片段|试听|加速|降速|变速|倍速|sped\s*up|slowed|nightcore|\b8d\b|8bit|tv\s*(size|ver)|小样|ai\s*(翻|cover|翻调)|改编|轻音乐|音乐团|器乐|演奏|口琴|萨克斯|双排键|手风琴|交响|弦乐|古筝|二胡|琵琶|尤克里里|新歌声|好声音|我是歌手|歌手\s*20|蒙面唱将|我们的歌|天赐的声音|跨界歌王|声生不息|披荆斩棘|乘风破浪|中国新说唱|明日之子|春晚|跨年|金曲奖|金坷垃|鬼畜|恶搞|搞笑|电音|慢摇|车载|喊麦|抖音|快手|铃声|彩铃|高潮|连播|循环|蹦迪|弹鼓|咚鼓|抖腿|社会摇|重低音|土嗨|梗曲|念白|配音)/i;

  /** 翻唱/翻弹/改编这类「不是本人那条录音」的标题标记（跨语言也认日文写法） */
  function relayCoverMark(text) {
    var s0 = relayToSimplified(relayWiden(text));
    return NON_ORIGINAL_RE.test(s0);
  }

  /** 括号里这些是「同一条录音的另一种叫法」，不算可疑：版本词、出处、音质标注 */
  var BENIGN_TAG_RE = /(feat|ft\.|with\b|remaster|remastered|version|edition|\bver\b|album|single|deluxe|explicit|clean|mono|stereo|original|ost|soundtrack|原声|原声带|主题曲|主题歌|片头|片尾|插曲|推广曲|宣传曲|电影|电视剧|网剧|短剧|综艺|纪录片|舞台剧|音乐剧|动画|游戏|配乐|专辑|收录|主打|digital|hi-?res|无损|立体声)/i;

  /** 标题里所有括号段（中英文括号都认） */
  function relayTagList(text) {
    var out = [], m, re = /[（(\[【]([^）)\]】]{1,40})[）)\]】]/g, s0 = String(text || '');
    while ((m = re.exec(s0))) { if (m[1]) out.push(m[1]); }
    return out;
  }

  /** 候选比 AM 侧多出来、又解释不了的括号段——「(金坷垃)」「(三分球版)」这种
   *  随便起的后缀。返回那一段，没有就返回空串。 */
  function relaySuspectTag(wantTitle, candTitle, candArtists) {
    var base = {}, i;
    var wt = relayTagList(wantTitle);
    for (i = 0; i < wt.length; i++) base[relayKeys(wt[i]).join('|')] = 1;
    var arts = {};
    var ak = relayArtistKeys(candArtists || []);
    for (i = 0; i < ak.length; i++) arts[ak[i]] = 1;
    var ct = relayTagList(candTitle);
    for (i = 0; i < ct.length; i++) {
      var seg = ct[i], k = relayKeys(seg).join('|');
      if (k && base[k]) continue;                       // AM 那边也有同一段
      if (BENIGN_TAG_RE.test(seg)) continue;            // 版本/出处/音质
      if (/^(feat|ft)\.?\s/i.test(seg)) continue;
      if (arts[relayKeys(seg)[0] || '']) continue;      // 括号里就是署名人
      return seg;
    }
    return '';
  }

  function relayCandAlbumKey(cand) {
    if (!cand) return '';
    if (cand.albumKey) return cand.albumKey;
    var a = String(cand.album || '');
    return a ? (relayKeys(a)[0] || '') : '';
  }

  /** 同一条录音可能有好几套名字（外区本地化 / 罗马字 / 繁体）：任何一套对上都算对上，
   *  分数取最高的那一套；艺人、版本、时长这些硬条件一套都不放宽。 */
  function relayScoreAny(want, cand) {
    var list = want && want.variants;
    if (!list || !list.length) return relayScoreCore(want, cand);
    var best = -1;
    for (var vi = 0; vi < list.length; vi++) {
      var sv = relayScoreCore(list[vi], cand);
      if (sv > best) best = sv;
    }
    return best;
  }

  function relayScore(want, cand) { return relayScoreAny(want, cand); }

  function relayScoreCore(want, cand) {
    var candKeys = relayKeys(cand.title);
    var alt = cand.altTitles || [];
    var altKeys = [];
    for (var ai = 0; ai < alt.length; ai++) altKeys = altKeys.concat(relayKeys(alt[ai]));
    if (!candKeys.length && !altKeys.length) return -1;
    // 标题带翻唱/翻弹/合唱/独唱版标记，而 AM 侧没有 → 不是这条录音，直接不认。
    // 网易上「同名同曲长、署名写着原唱」的翻唱太多，不挡就会被当成原版。
    if (relayCoverMark(cand.title) && !relayCoverMark(want.title)) return -1;
    var candAlbum = relayCandAlbumKey(cand);

    // 主标题先比；主标题对不上再比平台给的别名/译名（网易云 alia、tns）
    var hit = relayKeyHit(want.keys, candKeys);
    var viaAlt = false;
    if (!hit) {
      hit = relayKeyHit(want.keys, altKeys);
      viaAlt = !!hit;
    }
    if (!hit) {
      // 跨语言兜底：标题一个字都对不上（译名/罗马字/另一套写法），但艺人、专辑、
      // 时长三样都硬吻合，才算同一条录音。门槛比标题命中的候选高得多，只作补充。
      var dt0 = (want.ms > 0 && cand.ms > 0) ? Math.abs(want.ms - cand.ms) : -1;
      if (dt0 >= 0 && dt0 <= 1500 && want.albumKey && candAlbum && want.albumKey === candAlbum &&
        relayArtistHit(want.artists, relayArtistKeys((cand.artists || []).concat(cand.artistAliases || []))) &&
        relayVersionTag(want.title) === relayVersionTag(cand.title)) {
        return 210;
      }
      return -1;
    }

    // 艺人命中是第一道门：同名不同人的翻唱、beat、钢琴版一律不要
    var theirArtists = relayArtistKeys((cand.artists || []).concat(cand.artistAliases || []));
    // 5.4.0：低音质档「放到伴奏」的另一个入口——网易的用户上传同名条会把一堆大牌塞进
    // 艺人别名（真机实测：《稻香》id 3441643322，署名叫「Jay」，别名却是
    // 周杰伦/林俊杰/权志龙/章若楠 四个，音频根本不是这条录音，时长也差 25 秒）。
    // 两道闸：① 别名堆到 3 个以上，别名一律不算署名；② 只能靠别名才认上的候选，
    // 时长差必须 ≤5 秒（真正跨语言的同一首歌都是秒级吻合）。
    var aliasN = (cand.artistAliases || []).length;
    if (aliasN >= 3) theirArtists = relayArtistKeys(cand.artists || []);
    var aliasOnly = !relayArtistHit(want.artists, relayArtistKeys(cand.artists || []));
    // AM 这条曲目自己没带艺人（合辑 / 用户上传 / 部分单曲条目）：没有第一凭证，
    // 就不许开宽口径——只认「歌名完全相同 + 时长 2.5 秒内 + 版本一致」。
    if (!want.artists.length) {
      if (hit !== 'exact') return -1;
      // 2.4.24：艺人、时长两样都缺（外区歌单条目元数据不全时就是这样），旧规则
      // 下面两条都过不了，整首歌直接候选 0、连取流都不发——真机日志里「搜索 870ms
      // · 候选 0」且什么原因都看不出来，就是这一支。模糊开着时给一次退路：只认
      // 歌名完全相同 + 版本一致 + 不是翻唱/伴奏/片段 + 时长在 1~15 分钟，给低分，
      // 并标成「模糊·近似」，让人一眼看出不是原唱那条录音。模糊关着就照旧不猜。
      if (!(want.ms > 0 && cand.ms > 0)) {
        // 3.4.6：AM 侧署名和时长**两样都没有**时，旧规则要求先手动开「模糊」，
        // 否则整首直接候选 0（真机里就是「这歌 AM 插件放不了」）。现在留一档
        // 默认就走的近似：歌名完全相同 + 版本一致 + 不是翻唱/伴奏/片段 +
        // 时长在 1~15 分钟，给 140 分，排在所有正常候选之后，并在播放条标「模糊」。
        // 凭证为零时「放一条同名的整曲」比「什么都不放」有用；有署名的候选一律
        // 走不到这一支（署名对不上在前面就被拒了）。
        if (!(cand.ms > 60000 && cand.ms <= 900000)) return -1;
        if (relayVersionTag(want.title) !== relayVersionTag(cand.title)) return -1;
        if (relayCoverMark(cand.title)) return -1;
        cand.coverOnly = true;
        cand.coverFuzzy = true;
        return relayFuzzyOn() ? 150 : 140;
      }
      if (Math.abs(want.ms - cand.ms) > 2500) return -1;
      if (relayVersionTag(want.title) !== relayVersionTag(cand.title)) return -1;
      return 250;
    }
    if (!relayArtistHit(want.artists, theirArtists)) {
      // 1.3.0：以前这里给「同名、时长也差不多、署名不同」的候选留了 120 分兜底，
      // 本意是接版权重发。实测网易/咪咕上同名翻唱极多（《晴天 (原唱 周杰伦)》、
      // 《lemon(cos：米津玄师)》、《夜に駆ける (feat. …)》），时长几乎一样，
      // 一给分就会顶掉真原版，让人听成别人的翻唱。现在一律不接：
      // 歌手对不上就不是这条录音，交给宿主去问别的音源。
      // 只留一种例外：平台没写歌手（列表为空）且标题键完全相同、时长差 ≤1 秒，
      // 这种多半是纯伴奏库/合辑条目，给 200 分排在正常候选之后。
      if (hit !== 'exact') return -1;
      if (theirArtists.length) return -1;
      if (!(want.ms > 0 && cand.ms > 0 && Math.abs(want.ms - cand.ms) <= 1000)) return -1;
      if (relayVersionTag(want.title) !== relayVersionTag(cand.title)) return -1;
      return 200;
    }
    // 候选比 AM 侧多出两个以上艺人：多半是「原唱 + 一堆翻唱」的上传号
    // （网易云的《青花瓷（正式版）》挂着 周杰伦./街道办GDC/欧阳耀莹），不是这条录音
    if (relayArtistCount(cand.artists || []) > (want.artistCount || want.artists.length) + 1) return -1;

    // 5.1.5：候选标题多出一截解释不了的括号（「(金坷垃)」「(某某个版本)」）——不认。
    // 词表挡不住的那些随口起的后缀走这一支：只有「专辑同名 + 时长 2 秒内」两样硬对上才放。
    var susTag = relaySuspectTag(want.title, cand.title, (cand.artists || []).concat(cand.artistAliases || []));
    if (susTag) {
      var dSus = (want.ms > 0 && cand.ms > 0) ? Math.abs(want.ms - cand.ms) : -1;
      if (!(want.albumKey && candAlbum && want.albumKey === candAlbum && dSus >= 0 && dSus <= 2000)) return -1;
    }

    var myVer = relayVersionTag(want.title);
    var itsVer = relayVersionTag(cand.title);
    // 版本标签必须一致：插件抢在宿主前面返回，放错版本（原版换成 Live、
    // 换成伴奏）比不放更糟，这一档一律交回宿主去问别的音源。
    // 唯一例外是重制版：同一场录音换了母带，听感几乎一样，一边标了 Remastered
    // 另一边没标时按同一条录音接，只压 15 分。别的版本（Live / 伴奏 / Remix /
    // 变速 / TV size / Demo）照样不接。
    var remasterPair = (myVer === 'remaster' && itsVer === '') || (itsVer === 'remaster' && myVer === '');
    if (myVer !== itsVer && !remasterPair) return -1;
    var s0 = 300;
    if (remasterPair) s0 -= 15;

    var diff = (want.ms > 0 && cand.ms > 0) ? Math.abs(want.ms - cand.ms) : -1;
    // 差 40 秒以上的不是「版本不同」而是另一条东西：酷我把只有一段的曲子按片段
    // 上架（27s/112s），串烧/megamix 也常套同名前缀。这种一律不接——放出去就是
    // 听半分钟自动跳下一首，比不给更糟。
    if (diff > 40000) return -1;
    // 5.4.0：署名只能靠别名/译名才对上的，时长差 >5 秒一律不认（见上面别名堆叠那段注释）
    if (aliasOnly && diff > 5000) return -1;
    // AM 没给时长（偶发）：这时「差多少秒」这条尺子用不了，只剩歌名 + 艺人两道凭证，
    // 先用绝对时长把片段（<45s）和整段混音/串烧（>15min）筛掉。
    if (diff < 0 && cand.ms > 0 && (cand.ms < 45000 || cand.ms > 900000)) return -1;
    // 艺人集合完全一致（不是包含关系）才给这一档：同名歌有「周杰伦」和
    // 「周杰伦 / 某某」两条时，优先原版那条，别让加长/合作版顶上来。
    var artistExact = false;
    if (want.artists.length && theirArtists.length && want.artists.length === theirArtists.length) {
      var mA = want.artists.slice().sort().join('|'), tA = theirArtists.slice().sort().join('|');
      artistExact = (mA === tA);
    }
    if (diff >= 0) {
      if (diff <= 1000) s0 += 80;                   // 同一母带，秒级吻合
      else if (diff <= 2500) s0 += 60;
      else if (diff <= 5000) s0 += 45;
      else if (diff <= 10000) s0 += 30;
      else if (diff <= 20000) s0 += 10;
      else s0 -= 40;                                // 20~40 秒：多半是加长版/剪辑版
    }
    if (hit !== 'exact') s0 -= 20;                  // 标题只做到包含关系的，压一档
    if (viaAlt) s0 -= 10;                           // 靠译名/别名对上的，再压一档
    if (artistExact) s0 += 15;                      // 署名人一模一样，比包含关系更可信
    // 专辑名也吻合：同区同一条目一张专辑，跨语言时这是最稳的第二凭证
    if (want.albumKey && candAlbum && want.albumKey === candAlbum) s0 += 25;
    return s0;
  }

  // 版本对不上时（AM 是录音室版、其它平台只有 Live/现场）给一条 60 分保底。
  // 它排在所有 120 分以上的候选之后，只在正规版本全灭时才轮到；
  // 用意是「有完整录音」优于「放 30 秒试听」，但伴奏/纯音乐一律不放。
  function relayLenientScoreAny(want, cand) {
    var list = want && want.variants;
    if (!list || !list.length) return relayLenientScoreCore(want, cand);
    var best = -1;
    for (var vi = 0; vi < list.length; vi++) {
      var sv = relayLenientScoreCore(list[vi], cand);
      if (sv > best) best = sv;
    }
    return best;
  }

  function relayLenientScore(want, cand) { return relayLenientScoreAny(want, cand); }

  function relayLenientScoreCore(want, cand) {
    var candKeys = relayKeys(cand.title);
    var alt = cand.altTitles || [];
    for (var a2 = 0; a2 < alt.length; a2++) candKeys = candKeys.concat(relayKeys(alt[a2]));
    if (!candKeys.length || !want.key) return -1;
    if (!relayKeyHit(want.keys, candKeys)) return -1;
    var t = String(cand.title || '');
    if (/伴奏|纯音乐|消音|karaoke|instrumental|off\s*vocal|钢琴版|吉他版|八音盒/i.test(t)) return -1;
    if (relayCoverMark(cand.title) && !relayCoverMark(want.title)) return -1;
    // 5.1.5：多出来又解释不了的括号段，兜底档也不认（除非专辑同名，说明是同一张碟的条目）
    var susTagL = relaySuspectTag(want.title, cand.title, (cand.artists || []).concat(cand.artistAliases || []));
    if (susTagL) {
      var lbKey = relayCandAlbumKey(cand);
      if (!(want.albumKey && lbKey && want.albumKey === lbKey)) return -1;
    }
    var theirArtists = relayArtistKeys(cand.artists);
    if (!relayArtistHit(want.artists, theirArtists)) return -1;
    if (relayArtistCount(cand.artists || []) > (want.artistCount || want.artists.length) + 1) return -1;
    if (!(want.ms > 0 && cand.ms > 0)) return -1;
    // 兜底档也守版本：一边是原版、另一边是现场/伴奏/混音，属于两条不同录音，
    // 交出去只会让人听到突然的掌声或者纯伴奏。重制版（remaster）不算，放行。
    var myVer = relayVersionTag(want.title);
    var itsVer = relayVersionTag(cand.title);
    var HARD_VER = { live: 1, instrumental: 1, remix: 1, spedup: 1, tvsize: 1, demo: 1 };
    if (myVer !== itsVer && (HARD_VER[myVer] || HARD_VER[itsVer])) return -1;
    var diff = Math.abs(want.ms - cand.ms);
    if (diff > 60000) return -1;               // 差一分钟以上多半是串烧
    return diff <= 15000 ? 70 : 60;
  }
  // ---- 翻唱模糊（1.6.9）----------------------------------------------------
  // 翻唱兜底原来只有一档：歌名对得上 + 时长差 20 秒内 + 有署名人（准确优先）。
  // 但翻唱/搬运号起名极自由：《晴天》能写成《晴天（温柔女声版）》《周杰伦-晴天 cover》，
  // 只写副标题的也不少。所以加一档「模糊」：打开后权重从「名字对得上」挪到
  // 「这条录音到底能不能听」——名字只过一道相似度低门槛，时长放到 45 秒，
  // 现场翻唱也接；关掉仍走原来的准确匹配。
  // 两档靠分数分先后：严格 40 > 模糊 30，模糊候选永远不许顶掉严格候选；
  // 伴奏 / 纯音乐 / 消音 / 混音 / 串烧 / 片段两档都不放（听感已经不是这首歌了）。
  var RELAY_FUZZY_KEY = 'am-relay-fuzzy:';
  var relayFuzzyCache = null;
  function relayFuzzyOn() {
    if (relayFuzzyCache !== null) return relayFuzzyCache;
    var slot = String(SESSION_SLOT || 'am-session');
    var v = null;
    try { v = coda.storage.get(RELAY_FUZZY_KEY + slot, null); } catch (e) { v = null; }
    // 迁移：1.6.8 以前开过「翻唱兜底」的，等于现在开着「模糊」
    if (v === null) {
      var oldV = null;
      try { oldV = coda.storage.get(RELAY_COVER_LEGACY_KEY + slot, null); } catch (e0) { oldV = null; }
      if (oldV === true || oldV === 1 || oldV === '1') {
        v = '1';
        try { coda.storage.set(RELAY_FUZZY_KEY + slot, '1'); } catch (e1) { }
      }
    }
    relayFuzzyCache = (v === true || v === 1 || v === '1');
    return relayFuzzyCache;
  }
  /** 显式开关「模糊」（设置页/测试都走这里）：改了松紧就把 miss 缓存作废，别让旧结论压 5 分钟 */

  /** 文本主导的文字体系：han/kana/hangul/cyrillic/latin（用来判断「是不是跨语言的另一次演唱」）
   *  日文歌名常混汉字，所以汉字要在假名之后判；韩文歌名也常混汉字。 */
  function relayScriptClass(text) {
    var s0 = String(text || '');
    var han = 0, kana = 0, hangul = 0, cyr = 0, lat = 0;
    for (var i = 0; i < s0.length; i++) {
      var c = s0.charCodeAt(i);
      if (c >= 0x3040 && c <= 0x30ff) kana++;
      else if (c >= 0x31f0 && c <= 0x31ff) kana++;
      else if (c >= 0xac00 && c <= 0xd7af) hangul++;
      else if (c >= 0x0400 && c <= 0x04ff) cyr++;
      else if (c >= 0x4e00 && c <= 0x9fff) han++;
      else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) lat++;
    }
    if (kana) return 'kana';
    if (hangul) return 'hangul';
    if (cyr) return 'cyrillic';
    if (han) return 'han';
    if (lat) return 'latin';
    return '';
  }

  var COVER_BAN_RE = NON_ORIGINAL_RE;

  function relayTitleBigrams(key) {
    var s0 = String(key || '');
    var out = [];
    for (var i = 0; i + 1 < s0.length; i++) out.push(s0.substr(i, 2));
    return out;
  }
  /** 歌名相似度（二元组 Dice 系数，0~1）：只用于模糊档，严格档不碰 */
  function relayTitleSim(mine, theirs) {
    var a = relayTitleBigrams(mine), b = relayTitleBigrams(theirs);
    if (!a.length || !b.length) return 0;
    var hit = 0, used = {};
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) {
        if (used[j]) continue;
        if (a[i] === b[j]) { used[j] = 1; hit++; break; }
      }
    }
    return (2 * hit) / (a.length + b.length);
  }

  /** 翻唱候选分档：严格 40（关模糊时的行为）/ 模糊 30（开模糊时新增）；不放返回 -1 */
  function relayCoverScoreAny(want, cand) {
    var list = want && want.variants;
    if (!list || !list.length) return relayCoverScoreCore(want, cand);
    var best = -1;
    for (var vi = 0; vi < list.length; vi++) {
      var sv = relayCoverScoreCore(list[vi], cand);
      if (sv > best) best = sv;
    }
    return best;
  }

  function relayCoverScore(want, cand) { return relayCoverScoreAny(want, cand); }

  function relayCoverScoreCore(want, cand) {
    if (!want || !cand) return -1;
    var title = String(cand.title || '');
    if (!title) return -1;
    if (COVER_BAN_RE.test(title)) return -1;
    // 钢琴/纯器乐翻奏：候选名带 piano/钢琴 而原曲没有，多半是钢琴版演奏（听不到人声）
    if (/piano|钢琴/i.test(title) && !/piano|钢琴/i.test(String(want.title || ''))) return -1;
    var wantVer = relayVersionTag(want.title);
    var candVer = relayVersionTag(cand.title);
    if (wantVer === '' && (candVer === 'remix' || candVer === 'instrumental')) return -1;
    var allKeys = relayKeys(title);
    var alt = cand.altTitles || [];
    for (var i = 0; i < alt.length; i++) allKeys = allKeys.concat(relayKeys(alt[i]));
    var hit = relayKeyHit(want.keys, allKeys);
    var sim = 0;
    if (!hit) {
      for (var k = 0; k < allKeys.length && !sim; k++) sim = relayTitleSim(want.key, allKeys[k]);
    }
    var theirArtists = relayArtistKeys(cand.artists || []);
    var diff = (want.ms > 0 && cand.ms > 0) ? Math.abs(want.ms - cand.ms) : -1;
    // 「包含关系」在短歌名上极危险：《演员》和《临时演员》是两首歌，
    // 一旦按包含收下，用户听到的就是另一首歌。所以短名（≤3 字）只认完全相等，
    // 长名也要求短的一侧至少占长的 60%（《晴天》×《晴天-从前从前》这种要挡掉）。
    if (hit === 'loose') {
      var kw = String(want.key || ''), kc = '';
      for (var lk = 0; lk < allKeys.length; lk++) {
        if (allKeys[lk] && (!kc || allKeys[lk].length < kc.length)) kc = allKeys[lk];
      }
      var shorter = kw.length <= kc.length ? kw.length : kc.length;
      var longer = kw.length <= kc.length ? kc.length : kw.length;
      if (shorter <= 3 || (longer > 0 && shorter / longer < 0.6)) return -1;
    }
    if (!relayFuzzyOn()) return -1;          // 关模糊：只放原版，非本尊的一条都不收
    // 2.4.13：模糊只接本尊（或本尊署名的另一次出现），署名对不上的一条都不收。
    // 2.4.12 真机日志的原话是「外区匹配的歌声音不对」：《那天下雨了》被接成
    // 【AI田馥甄cover】|Rvioleck、《七里香》被接成「无暇的莫扎特」、《谁稀罕》
    // 被接成「WILL」、《花海》被接成「中孝介」（日文翻唱）、《爱你不差》被接成
    // 「Matthiaz」。歌名一样、时长也对，只有署名不是周杰伦——2.4.12 的严格档
    // 只看「候选有没有署名人」，没看署名是不是本尊，所以全放进来了。
    // 用户开模糊是想听这首歌，不是听别人翻唱，这里必须对得上。
    if (!relayArtistHit(want.artists || [], theirArtists)) {
      relayArtistSkip++;
      return -1;
    }
    // 2.4.6：跨文字体系的「同名不同语」不是同一首歌的另一次演唱，是另一首歌的翻唱。
    // 例：美区《Free to Be You》被接成中文 AI 翻唱《那天下雨了》，日文曲被接成中文填词版。
    // 原曲是外文标题时，只收外文标题的候选（或艺人能对上的本尊版本），中文翻唱一律不放。
    var wantSc = relayScriptClass(want.title);
    var candSc = relayScriptClass(title);
    if (wantSc && wantSc !== 'han' && candSc === 'han' &&
      !relayArtistHit(want.artists, relayArtistKeys(cand.artists || []))) {
      relayCrossScriptSkip++;
      return -1;
    }
    // 严格档：歌名就是同一个名字（括号里的版本词早被剥掉），时长差 20 秒内
    if (hit === 'exact' && theirArtists.length && diff >= 0 && diff <= 20000) return 40;
    // 模糊档：只求「能听这首歌」
    if (cand.ms > 0 && cand.ms < 60000) return -1;          // 片段不放，免得听半分钟跳歌
    if (diff < 0 || diff > 45000) return -1;                // 时长要么对得上，要么差得不多
    // 短歌名没有「相似」可言（差一个字就变另一首），模糊档也只认完全相等
    if (String(want.key || '').length <= 3 && hit !== 'exact') return -1;
    if (!hit && sim < 0.5) return -1;                       // 名字至少得沾一半
    if (!theirArtists.length) return (hit === 'exact' && diff <= 10000) ? 30 : -1;
    if (candVer === 'acoustic' && wantVer !== 'acoustic') return -1;
    if ((candVer === 'spedup' || candVer === 'tvsize' || candVer === 'demo') && wantVer !== candVer) return -1;
    if (candVer === 'remaster') return 30;                  // 重制版听着一样，放行
    return 30;
  }

  // 1.5.2：网易云在链路上时好时坏，一旦挂住就会把整首歌的等待拉到 3 秒以上。
  // 记一下「刚才挂过」，接下来 5 分钟只给它 1.2 秒——它真能回也就百来毫秒，回不来就别拖累别人。
  var neteaseHungUntil = 0;
  // 1.6.9：网易的 web 搜索端点（/api/search/get/web）现在经常直接回
  // 「操作频繁，请稍候再试 405」，而 /api/cloudsearch/pc 一直是 200 且更快，
  // 所以把 cloudsearch 提到主路，web 只当兜底，405 一次就熔断 10 分钟。
  var neteaseWebBannedUntil = 0;
  var neteaseCloudBannedUntil = 0;
  async function neteaseSearch(query, timeoutMs) {
    var out = [];
    var budget = timeoutMs || 9000;
    // 主路：cloudsearch/pc
    if (Date.now() >= neteaseCloudBannedUntil) {
      try {
        var t0 = Date.now();
        out = await neteaseCloudSearch(query, Math.max(900, Math.min(budget, 2400)));
        if (Date.now() - t0 >= Math.max(900, Math.min(budget, 2400)) - 80 && !out.length) {
          neteaseCloudBannedUntil = Date.now() + 10 * 60 * 1000;
        }
      } catch (eC) { out = []; }
    }
    if (out.length >= 3) return out;
    // 兜底：老的 web 端点（只在没被风控时才问）
    if (Date.now() >= neteaseWebBannedUntil) {
      var more = await neteaseWebSearch(query, Math.max(900, Math.min(budget, 1400))).catch(function () { return []; });
      var seen = {};
      for (var i0 = 0; i0 < out.length; i0++) seen[out[i0].provider + ':' + out[i0].id] = 1;
      for (var i1 = 0; i1 < more.length; i1++) {
        var k1 = more[i1].provider + ':' + more[i1].id;
        if (seen[k1]) continue;
        seen[k1] = 1;
        out.push(more[i1]);
      }
    }
    return out;
  }

  async function neteaseWebSearch(query, timeoutMs) {
    var url = 'https://music.163.com/api/search/get/web?s=' + encodeURIComponent(query) +
      '&type=1&limit=20&offset=0';
    var tmo = timeoutMs || 1400;
    var cap = Date.now() < neteaseHungUntil ? 900 : 1400;
    if (tmo > cap) tmo = cap;
    var tStart = Date.now();
    var r = await (async function () {
      try {
        return await relayFetch(url, {
          timeout: tmo,
      headers: NETEASE_HEADERS,
        });
      } catch (eHang) {
        neteaseHungUntil = Date.now() + 5 * 60 * 1000;
        throw eHang;
      }
    })();
    var tUsed = Date.now() - tStart;
    // 405「操作频繁」是 IP 级风控：记下来，10 分钟内别再问这个端点
    if (r && r.json && Number(r.json.code) === 405) neteaseWebBannedUntil = Date.now() + 10 * 60 * 1000;
    if (tUsed >= tmo - 60) neteaseHungUntil = Date.now() + 5 * 60 * 1000;
    else if (tUsed < tmo / 2) neteaseHungUntil = 0;
    var songs = (r.json && r.json.result && r.json.result.songs) || [];
    var out = [];
    for (var i = 0; i < songs.length; i++) {
      var row = songs[i] || {};
      if (!row.id) continue;
      var names = [], arAlias = [];
      var ars = row.artists || row.ar || [];
      for (var j = 0; j < ars.length; j++) {
        if (ars[j] && ars[j].name) names.push(ars[j].name);
        if (ars[j] && Array.isArray(ars[j].alias)) arAlias = arAlias.concat(ars[j].alias);
      }
      // alia / tns 是网易云自己的「别名 / 译名」字段，跨语言就靠它把
      // 「夜に駆ける」和「向夜晚奔去」对上
      var alt = [];
      if (Array.isArray(row.alia)) alt = alt.concat(row.alia);
      if (Array.isArray(row.tns)) alt = alt.concat(row.tns);
      out.push({
        provider: 'netease',
        id: String(row.id),
        title: String(row.name || ''),
        artists: names,
        artistAliases: arAlias,
        altTitles: alt,
        album: String((row.album && row.album.name) || (row.al && row.al.name) || ''),
        ms: relayMs(row.duration),
      });
    }
    return out;
  }

  async function neteaseCloudSearch(query, timeoutMs) {
    var url = 'https://music.163.com/api/cloudsearch/pc?s=' + encodeURIComponent(query) +
      '&type=1&limit=20&offset=0&total=true';
    var r = await relayFetch(url, {
      timeout: timeoutMs || 2400,
      headers: NETEASE_HEADERS,
    });
    var rows = (r.json && r.json.result && r.json.result.songs) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      if (!row.id) continue;
      var names = [], arAlias = [];
      var ars = row.ar || row.artists || [];
      for (var j = 0; j < ars.length; j++) {
        if (ars[j] && ars[j].name) names.push(ars[j].name);
        if (ars[j] && Array.isArray(ars[j].alias)) arAlias = arAlias.concat(ars[j].alias);
      }
      var alt = [];
      if (Array.isArray(row.alia)) alt = alt.concat(row.alia);
      if (Array.isArray(row.tns)) alt = alt.concat(row.tns);
      out.push({
        provider: 'netease',
        id: String(row.id),
        title: String(row.name || ''),
        artists: names,
        artistAliases: arAlias,
        altTitles: alt,
        album: String((row.al && row.al.name) || (row.album && row.album.name) || ''),
        ms: relayMs(row.dt || row.duration),
      });
    }
    return out;
  }

  /** 4.6.3：汽水搜索。五家常规平台都没找到像样的候选时才问它，
   *  接口就是汽水车里那套 v2 搜索，回的 item_id 正是汽水曲目号。
   *  它家的独占曲（新歌、说唱、网络热歌）在别家平台根本不存在。 */
  async function qsSearch(query, timeoutMs) {
    var out = [];
    var tmo = Math.max(900, Math.min(Number(timeoutMs) || 2000, 2600));
    var url = 'https://api-vehicle.volcengine.com/v2/search/type?keyword=' + encodeURIComponent(query) +
      '&search_type=music&limit=20&real_offset=0&search_source=qishui';
    var r = null;
    try {
      r = await relayFetch(url, {
        timeout: tmo,
        headers: { 'User-Agent': RELAY_UA_WEB, 'Accept': 'application/json', 'Referer': 'https://music.douyin.com/' },
      });
    } catch (eQ) { return out; }
    var body = (r && r.json) || null;
    if (!body && r && r.text) { try { body = JSON.parse(r.text); } catch (eP) { body = null; } }
    var rows = (body && body.data && body.data.list) || [];
    for (var i = 0; i < rows.length; i++) {
      var s = rows[i] || {};
      if (!s.item_id) continue;
      var title = String(s.title || '');
      if (!title) continue;
      var names = [];
      var au = s.author_info && s.author_info.name ? String(s.author_info.name) : '';
      if (au) names.push(au);
      out.push({
        provider: 'qs',
        id: String(s.item_id),
        title: title,
        artists: names,
        album: '',
        ms: relayMs(s.duration),
      });
    }
    return out;
  }

  async function miguSearch(query, timeoutMs) {
    var url = 'https://app.u.nf.migu.cn/pc/resource/song/item/search/v1.0?text=' + encodeURIComponent(query);
    var r = await relayFetch(url, {
      timeout: timeoutMs || 9000,
      headers: { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://music.migu.cn/' },
    });
    var rows = Array.isArray(r.json) ? r.json : ((r.json && r.json.data && r.json.data.list) || []);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      if (!row.contentId || !row.copyrightId) continue;
      var names = [];
      var singers = row.singerList || [];
      for (var j = 0; j < singers.length; j++) {
        if (singers[j] && singers[j].name) names.push(singers[j].name);
      }
      var alt = [];
      if (row.translateName && String(row.translateName) !== String(row.songName || '')) alt.push(String(row.translateName));
      out.push({
        provider: 'migu',
        id: String(row.contentId),
        copyrightId: String(row.copyrightId),
        title: String(row.songName || ''),
        artists: names,
        altTitles: alt,
        album: String(row.albumName || (row.album && row.album.name) || ''),
        ms: relayMs(row.duration),
      });
    }
    return out;
  }

  // ---- QQ 音乐（可选源） ---------------------------------------------------
  // QQ 的 vkey 必须带账号 Cookie 才给完整音频，没 Cookie 只会回空 purl 或 RS 试听。
  // 所以这条源默认关闭：密钥槽位 qq-cookie 或下面常量任一有值才启用。
  var QQ_SLOT = 'qq-cookie';
  var QQ_COOKIE_FALLBACK = '';   // 自用时可把 Cookie 填这里再打包（不要发布带 Cookie 的包）

  var qqCookieCache = null;
  function qqCookie() {
    if (qqCookieCache !== null) return qqCookieCache;
    var c = '';
    try { c = coda.secrets.get(QQ_SLOT) || ''; } catch (e) {}
    if (!c) c = QQ_COOKIE_FALLBACK;
    qqCookieCache = String(c || '').replace(/\s+/g, ' ').trim();
    return qqCookieCache;
  }

  function qqUin() {
    var m = /(?:^|;\s*)uin=o?(\d+)/.exec(qqCookie());
    return m ? m[1] : '';
  }

  /** 是否已登录 QQ（有 uin + 播放密钥）；失败一律当未登录，绝不抛 */
  function qqLoggedInSafe() {
    try {
      var c = qqCookie();
      return !!(qqUin() && /(?:qqmusic_key|qm_keyst)=/.test(c));
    } catch (e) { return false; }
  }

  async function qqSearch(query, timeoutMs) {
    var url = 'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=20&format=json&t=0&w=' +
      encodeURIComponent(query);
    var r = await relayFetch(url, {
      timeout: timeoutMs || 9000,
      headers: { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://y.qq.com/' },
    });
    var rows = (r.json && r.json.data && r.json.data.song && r.json.data.song.list) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var mid = row.songmid || (row.mid) || '';
      if (!mid) continue;
      var names = [];
      var singers = row.singer || [];
      for (var j = 0; j < singers.length; j++) {
        if (singers[j] && singers[j].name) names.push(String(singers[j].name));
      }
      // 搜索结果里的歌名带 <em> 高亮，不去掉会把匹配键弄脏
      var title = String(row.songname || '').replace(/<[^>]+>/g, '');
      out.push({
        provider: 'qq',
        id: String(mid),
        songid: row.songid,
        mediaMid: String(row.media_mid || row.file && row.file.media_mid || mid),
        title: title,
        artists: names,
        album: String(row.albumname || ''),
        ms: Math.round((Number(row.interval) || 0) * 1000),
      });
    }
    return out;
  }

  async function qqStream(cand, timeoutMs) {
    var ck = qqCookie();
    if (!ck) return null;
    var mid = String(cand.id || '');
    if (!mid) return null;
    var uin = qqUin();
    var param = {
      guid: '10000',
      songmid: [mid],
      songtype: [0],
      uin: uin || '0',
      loginflag: 1,
      platform: '20',
    };
    var body = JSON.stringify({
      req_0: { module: 'vkey.GetVkeyServer', method: 'CgiGetVkey', param: param },
      comm: { uin: uin ? Number(uin) : 0, format: 'json', ct: 24, cv: 0 },
    });
    var r = await relayFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      body: body,
      timeout: 9000,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': RELAY_UA_WEB,
        'Referer': 'https://y.qq.com/',
        'Cookie': ck,
      },
    });
    var d = r.json && r.json.req_0 && r.json.req_0.data;
    var info = d && d.midurlinfo && d.midurlinfo[0];
    var purl = info && info.purl;
    if (!purl) return null;
    // RS 是 QQ 的试听标记，fileSize 过小同理；碎片不如不给
    if (/RS/.test(String(purl)) || (Number(info.fileSize) > 0 && Number(info.fileSize) < 700000)) {
      coda.log.info('relay: QQ 只给试听片段，换下一个候选');
      return null;
    }
    var sip = (d.sip && d.sip.length) ? d.sip : ['https://dl.stream.qqmusic.qq.com/'];
    var url = String(sip[0] + purl).replace(/^http:\/\//i, 'https://');
    return { url: url, quality: 'standard', format: 'mp3', bitrate: 320000 };
  }

  // ---- QQ 扫码登录（菜单里手动触发，插件不会自己弹） ----------------------
  // 设计口径：
  // 1) 只有用户在搜索框写「QQ 登录」并点联想词时才打开登录页，任何加载/播放路径都不弹；
  // 2) 登录状态只落本机钥匙串槽位 qq-cookie，打包里不带任何人的 Cookie；
  // 3) 退出登录就是清槽位 + 清接力缓存，其它账号换人用不需要重装插件。

  /** 只保留 vkey 真正要用的 Cookie，别把整包脏 Cookie 写进钥匙串 */
  var QQ_COOKIE_KEEP = /^(uin|p_uin|skey|p_skey|qqmusic_key|qm_keyst|psrf_musickey_createtime|psrf_qqopenid|psrf_qqunionid|psrf_qqunionid2|psrf_qqaccess_token|psrf_qqrefresh_token|wxuin|wxskey|wxopenid|wxunionid|euin|luin|yqq_stat|pgv_pvid)$/;

  function qqClearLogin() {
    try { coda.secrets.set(QQ_SLOT, null); } catch (e) { }
    qqCookieCache = null;
    try { relayCache = {}; relayCacheCount = 0; relayHiCache = {}; relayRankCache = {}; relayPicked = {}; relayPickedCount = 0; } catch (e2) { }
  }

  /** 登录后自检一次取流：能拿到直链说明这条源真的起作用了，拿不到也把原因说清 */

  // ---- 2.4.14：QQ 登录走 QQ 互联的扫码页 --------------------------------
  // 以前直接把 https://y.qq.com/ 塞进网页会话，那是手机版首页：推荐/排行/歌单
  // 一应俱全，就是没有登录入口（用户截图里翻遍都找不到），所以永远扫不到码。
  // 现在开的是 QQ 互联的授权页（display=pc），出来的就是标准扫码页；扫完确认后
  // 跳回 y.qq.com/portal/wx_redirect.html，地址里带 code，再拿 code 换 QQ 音乐票据。
  // 同一套流程 Coda 自己的 QQ 音乐插件在用，客户端认的就是这一套。
  var QQ_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  var QQ_WEB_REDIRECT = 'https://y.qq.com/portal/wx_redirect.html';

  /** 搜索框指令：QQ 登录 / QQ 状态 / 退出 QQ。只由用户输入触发，绝不自动调用 */
  function qqTake(keyword) {
    var raw = cmdStrip(keyword).replace(/\s+/g, '');
    if (!raw) return false;
    var low = raw.toLowerCase();
    var isLogin = /^(qq登录|登录qq|qq音乐登录|qq扫码登录|扫码登录qq|登录qq音乐|qq登录页)$/.test(low);
    var isState = /^(qq状态|qq登录状态|qq账号|qqid)$/.test(low);
    var isOut = /^(退出qq|qq退出|qq登出|清除qq|qq清除|qq注销)$/.test(low);
    if (!isLogin && !isState && !isOut) return false;
    // 2.6.0：播放端不再跨源匹配，QQ 这条「外语原版」通道没有用武之地。
    // 指令保留只是为了不落进搜索；退出 QQ 仍会把本地票据清干净。
    if (isOut) { try { qqClearLogin(); } catch (e0) { } }
    try {
      lgWarn('QQ：已停用（内置源不需要 QQ 登录）' + (isOut ? '，本地票据已清' : ''));
    } catch (e1) { }
    try { coda.ui.toast('QQ：已停用（内置源不需要 QQ 登录）'); } catch (e2) { }
    return true;
  }

  async function qqLyric(mid, timeoutMs) {
    var url = 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' +
      encodeURIComponent(mid) + '&format=json&nobase64=1&g_tk=5381';
    var r = await relayFetch(url, {
      timeout: timeoutMs || 6000,
      headers: { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://y.qq.com/portal/player.html' },
    });
    var body = r.json || null;
    if (!body) return null;
    var lrc = body.lyric || '';
    if (!lrc) return null;
    return { lrc: String(lrc) };
  }

  /** 网易云取流。320k 被风控（-462）时降一档再要一次，128k 通常还能给 */
  async function neteaseStream(id, timeoutMs) {
    var tmo = timeoutMs || 9000;
    var rates = [320000, 128000];
    for (var i = 0; i < rates.length; i++) {
      var url = 'https://music.163.com/api/song/enhance/player/url?ids=%5B' + encodeURIComponent(id) + '%5D&br=' + rates[i];
      var r = await relayFetch(url, {
        timeout: tmo,
        headers: NETEASE_HEADERS,
      });
      var row = r.json && r.json.data && r.json.data[0];
      if (row && row.url) {
        var br = Number(row.br) || 0;
        // 网易对 VIP / 付费曲只回 30 秒试听（freeTrialInfo.end=30，size 也只够 30 秒）。
        // 把这种碎片交出去就是「听半分钟自动跳下一首」，比不给更糟：当作没拿到，
        // 让后面的候选和宿主的其它音源来兜。
        var trial = row.freeTrialInfo;
        var sizeN = Number(row.size) || 0;
        var secs = (br > 0 && sizeN > 0) ? Math.round(sizeN / (br / 8)) : 0;
        if ((trial && Number(trial.end) > 0 && Number(trial.end) < 61) || (secs > 0 && secs < 61)) {
          relayShortSkip++;      // 4.6.6：单源片段不再逐条刷日志，末尾一行汇总
          return null;
        }
        return {
          url: String(row.url).replace(/^http:\/\//i, 'https://'),
          quality: br >= 900000 ? 'lossless' : 'standard',
          format: String(row.type || 'mp3'),
          bitrate: br || undefined,
          size: Number(row.size) || undefined,
        };
      }
    }
    return null;
  }

  async function miguStream(cand, timeoutMs) {
    var q = 'toneFlag=PQ&netType=00&userId=&ua=Android_migu&version=5.1&channel=0146951' +
      '&copyrightId=' + encodeURIComponent(cand.copyrightId) +
      '&contentId=' + encodeURIComponent(cand.id) + '&resourceType=2';
    var r = await relayFetch('https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/sub/listenSong.do?' + q, {
      timeout: timeoutMs || 9000,
      headers: { 'User-Agent': 'Android_migu', 'Referer': 'https://music.migu.cn/' },
      redirect: 'manual',
    });
    if (/^https?:\/\//i.test(r.location || '')) {
      // 3.1.2：咪咕这条是「免登录直给」，VIP 曲常常只回一段推广/试听；它不给文件大小，
      // 所以自己探一次（HEAD，1.6 秒封顶）。明显不够整首就当没拿到，别把广告条交出去。
      var mu = r.location;
      var mlen = Number(r.length) || 0;
      if (!mlen && Number(cand.ms) > 90000) {
        try {
          var hp = await relayFetch(mu, { method: 'HEAD', timeout: Math.min(Number(timeoutMs) || 4000, 1600), aux: true });
          mlen = Number(hp.length) || 0;
        } catch (eMp) { mlen = 0; }
      }
      var msec = (mlen > 0 && Number(cand.ms) > 0) ? mlen * 8 / 128000 : 0;
      if (msec > 0 && msec < (Number(cand.ms) / 1000) * 0.6) {
        relayShortSkip++;        // 4.6.6：同上，压到汇总行
        return null;
      }
      return { url: mu, quality: 'standard', format: 'mp3', bitrate: 128000, expectBytes: mlen || undefined };
    }
    return null;
  }

  // ---- 酷我（第三源，1.3.5） ----------------------------------------------
  // 网易把韩语/日语热门曲几乎全锁成 VIP，咪咕的韩语库又基本是空的，两头一空就
  // 只能交回宿主。酷我给完整 128k mp3、不要求登录，港台老歌和 K-POP 覆盖面最广，
  // 所以补成第三路。缺点也明确：搜索排序噪音极大（同名翻唱、串烧、片段混排），
  // 因此它只是「第三源」，命中与否全部交给 relayScore 的艺人门 + 时长分档裁决。
  function kuwoCleanText(text) {
    return String(text || '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function kuwoSearch(query, timeoutMs) {
    var url = 'http://search.kuwo.cn/r.s?all=' + encodeURIComponent(query) +
      '&ft=music&itemset=web_2013&client=kt&pn=0&rn=15&rformat=json&encoding=utf8';
    var r = await relayFetch(url, {
      timeout: timeoutMs || 9000,
      headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'http://www.kuwo.cn/' },
    });
    var rows = [];
    if (r.json && Array.isArray(r.json.abslist)) rows = r.json.abslist;
    else if (r.text) {
      // 这个接口回的是「字段用单引号包起来」的伪 JSON，直接 JSON.parse 会炸
      try { rows = JSON.parse(r.text.replace(/'/g, '"')).abslist || []; } catch (e) { rows = []; }
    }
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var rid = String(row.MUSICRID || '').replace(/^MUSIC_/, '');
      if (!rid) continue;
      // 上传号爱在歌名前面编号（「1. 歌名」「61. 歌名」），不剥掉会污染标题键
      // 2.4.9：酷我的 NAME 只留主标题，版本标记（伴奏/演唱会/DJ/片段）全在 SONGNAME 里。
      // 以前用 NAME，结果「七里香 (伴奏)」进池时变成干净的「七里香」，被当成原版放出来；
      // 优先用 SONGNAME，脏版本才能被 COVER_BAN_RE 拦掉、现场版才能被标成「现场版」。
      var title = kuwoCleanText(row.SONGNAME || row.NAME || '').replace(/^\d{1,3}[.、]\s*/, '');
      if (!title) continue;
      var artist = kuwoCleanText(row.ARTIST);
      out.push({
        provider: 'kuwo',
        id: rid,
        title: title,
        artists: artist ? artist.split(/\s*[&、,]\s*/).filter(function (x) { return !!x; }) : [],
        album: kuwoCleanText(row.ALBUM),
        ms: relayMs(row.DURATION),
      });
    }
    return out;
  }

  async function kuwoStream(cand, timeoutMs) {
    if (!cand || !cand.id) return null;
    var r = await relayFetch('http://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_' +
      encodeURIComponent(cand.id), {
      timeout: timeoutMs || 8000,
      headers: { 'User-Agent': RELAY_UA_IOS },
    });
    var url = String(r.text || '').trim();
    if (!/^https?:\/\//i.test(url)) return null;
    // 酷我对「库里只有一段」的曲子回的就是真片段，时长字段本身也是片段长度，
    // relayScore 已经按它砍过一次；这里再用体积兜一层：128k 约 16KB/秒，
    // 明显不足整首的当作只拿到片段，不交出去。
    var len = Number(r.length) || 0;
    // 3.1.2：重定向回的 content-length 通常为空，这里补一次 HEAD 探大小，
    // 拿到就一并过「广告/片段」闸门（128k 下 30 秒的广告条只有 ~470KB）。
    if (!len && Number(cand.ms) > 90000) {
      try {
        var kh = await relayFetch(url, { method: 'HEAD', timeout: Math.min(Number(timeoutMs) || 8000, 1600), aux: true });
        len = Number(kh.length) || 0;
      } catch (eKh) { len = 0; }
    }
    if (len > 0 && Number(cand.ms) > 0) {
      var ksec = len * 8 / 128000;
      if (ksec < (Number(cand.ms) / 1000) * 0.6) {
        relayShortSkip++;        // 4.6.6：同上，压到汇总行
        return null;
      }
    }
    return { url: url, quality: 'standard', format: 'mp3', bitrate: 128000, expectBytes: len || undefined };
  }

  // ---- 酷狗（第四源，2.4.5） ----------------------------------------------
  // 宿主的外挂音源（洛雪协议的第三方脚本）只按 kw/kg/tx/wy/mg/qs 六个平台键被
  // 点名，AM 曲目的平台标识是 applemusic，它们按结构就不可能匹配——日志里那一串
  // 「没有找到同一首歌」就是这个原因，指望它们补位没有意义。
  // 所以第四个真正能做的源只能由插件自己接：酷狗是那六个平台里我们唯一还能免登录
  // 拿到的（搜索 mobilecdn 公开接口 + getSongInfo 免签名直链），覆盖港台老歌、
  // 日韩、现场/翻唱都比咪咕全。
  // 代价也很明确：免费直链只给 128k mp3，且版权曲回「需要付费」——拿不到就当没命中。
  async function kgSearch(query, timeoutMs) {
    // 这台机器的证书链对 mobilecdn.kugou.com 会报主机名不匹配，走 http 更稳（酷我那条也是 http）
    var url = 'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' +
      encodeURIComponent(query) + '&page=1&pagesize=15&showtype=1';
    var r = await relayFetch(url, {
      timeout: timeoutMs || 9000,
      headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://m.kugou.com/' },
    });
    var rows = (r.json && r.json.data && r.json.data.info) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var hash = String(row.hash || '');
      if (!hash) continue;
      // 酷狗搜索结果里 <em> 高亮标签混在歌名/艺人里，不剥掉会污染标题键
      var title = kuwoCleanText(String(row.songname || '').replace(/<[^>]*>/g, ''));
      if (!title) continue;
      var artist = kuwoCleanText(String(row.singername || '').replace(/<[^>]*>/g, ''));
      out.push({
        provider: 'kg',
        id: hash,
        title: title,
        artists: artist ? artist.split(/\s*[&、,\/]\s*/).filter(function (x) { return !!x; }) : [],
        album: kuwoCleanText(row.album_name),
        ms: relayMs(row.duration),
      });
    }
    return out;
  }

  async function kgStream(cand, timeoutMs) {
    if (!cand || !cand.id) return null;
    var r = await relayFetch('https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' +
      encodeURIComponent(cand.id), {
      timeout: timeoutMs || 8000,
      headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://m.kugou.com/' },
    });
    var j = (r.json || {});
    var url = String(j.url || '');
    // status 0 + error「需要付费」= 版权曲没给直链，当没拿到
    if (!/^https?:\/\//i.test(url)) return null;
    var bytes = Number(j.fileSize) || 0;
    var secs = Number(j.timeLength) || 0;
    // 只回片段（或明显短于整首）的当没拿到，免得听一半跳歌
    if (cand.ms > 0 && secs > 0 && secs * 1000 < cand.ms * 0.8) return null;
    var kbps = (bytes && secs) ? Math.round(bytes * 8 / secs / 1000) : 0;
    return {
      url: url,
      quality: 'standard',
      format: String(j.extName || 'mp3').toLowerCase(),
      bitrate: kbps ? kbps * 1000 : 128000,
      expectBytes: bytes || undefined,
    };
  }

  // ---- ISRC 跨区标题（1.3.5） ---------------------------------------------
  // 「同一首歌韩区匹配不到、切港区就行」的根子不在取流，而在**查询词**：内容是
  // 韩区时苹果只回韩文标题，三个源对韩文的召回都很差；切到港区，苹果给的是这条
  // 录音在港区的本地化标题（英文/中文），搜索一下就中。
  // AM 曲目自带 ISRC，拿它去别的区服把「同一条录音的当地标题」捞回来，等于不管
  // 内容区在哪都同时按港区/美区/台区搜一遍，从机制上抹平这个差异。
  // 2.4.10：顺序就是优先级——国区、港区排最前。这两个区的曲库最全、曲名也是
  // 中文平台最认的写法（简体 + 常用艺名），拿它们当「这首歌该怎么被搜到」的基准。
  var RELAY_ISRC_SF = ['cn', 'hk', 'tw', 'jp', 'kr', 'us'];
  // 同一首循环播放时不必每次重扫各区：标题不会变，缓存 30 分钟
  var relayTitleMemo = {};

  // 2.4.9：跨区元数据 = 同一录音在各区的「标题 + 艺人名」。
  // 美区把周杰伦唱成 Jay Chou、标题唱成 The Day It Rained，三个中文平台对这串
  // 英文的召回几乎是 0（美区日志里候选只有 0～1 条就是这个原因）。所以外区这条
  // 录音的中文名/中文艺人也算「同一首歌的凭证」，既当查询词，也当艺人命中依据。
  async function relayCrossMeta(item, budgetMs) {
    var isrc = String((item && (item.isrc || (item.data && item.data.isrc))) || '').trim();
    var rawIdB = String((item && (item.id || item.catalogId || (item.data && item.data.catalogId))) || '').trim();
    var dgB = /(\d{6,})/.exec(rawIdB);
    // 5.0.4：播放时「顺手学过」的国区名就是最准的查询词，有就零请求直接用。
    // 宿主回传的条目不一定带 isrc，所以两种键都试（zhLearn 两种键都写）。
    try {
      zhStore();
      var zp = zhName[zhKeyFor(isrc, dgB ? dgB[1] : '')];
      if (zp && zp.n) return { titles: [zp.n], artists: zp.a ? [zp.a] : [] };
    } catch (eZp) { }
    // 5.0.4：没有 isrc 但有目录 id 时，先在本区把 isrc 认回来再跨区。
    // 以前直接拿 id 去别的区查，而「本区独有」的曲目复制品换区一律 404
    // （实测《Yes! Tokyo》us 200 / cn hk jp kr tw 全 404），等于换名一次都没成功。
    if (!isrc && dgB) {
      try {
        var sfR = sfNowSync() || '';
        var byRev = sfR ? isrcByCatId(sfR, dgB[1]) : '';
        if (byRev) isrc = byRev;
        else if (sfR) {
          var rj = await api('/v1/catalog/' + sfR + '/songs/' + dgB[1], {
            quiet: true, timeout: 1500, query: { fields: 'isrc' },
          });
          var rRow = dataList(rj)[0];
          var rIs = realIsrc(rRow && rRow.attributes && rRow.attributes.isrc);
          if (rIs) {
            isrc = rIs;
            try { isrcCatLearn(rIs, sfR, dgB[1]); isrcCatSave(); } catch (eIL) { }
          }
        }
      } catch (eIR) { }
    }
    // 没有 ISRC 就退回曲目 id：AM 的 catalog id 是全球共用的，同一 id 在各区
    // 拿到的就是「这条录音在那个区叫什么名字」，这正是跨区换名要的东西。
    // id 可能被宿主包成 a.123 / i.123 / t123 之类，取其中的数字段即可。
    var rawId = String((item && item.id) || (item && item.catalogId) || '').trim();
    var dg = /(\d{6,})/.exec(rawId);
    var sid = dg ? dg[1] : '';
    var useId = false;
    if (!isrc) {
      if (!sid) {
        try { coda.log.info('relay: 跨区标题跳过（这条曲目没有 ISRC 也没有 catalog id：' + rawId + '）'); } catch (eS) { }
        return { titles: [], artists: [] };
      }
      useId = true;
    }
    var memoKey = (isrc ? 'isrc:' + isrc : 'id:' + sid);
    var memo = relayTitleMemo[memoKey];
    if (memo && Date.now() - memo.at < 30 * 60 * 1000) {
      return { titles: memo.list.slice(), artists: (memo.artists || []).slice() };
    }
    var nowSf = '';
    try { nowSf = await storefront(); } catch (e) { nowSf = ''; }
    var list = [];
    for (var i = 0; i < RELAY_ISRC_SF.length; i++) {
      if (RELAY_ISRC_SF[i] !== nowSf) list.push(RELAY_ISRC_SF[i]);
    }
    var sleep = function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    };
    var fail = {};
    var settled = await Promise.all(list.map(function (sf) {
      var task = apiRaw(useId ? ('/v1/catalog/' + sf + '/songs/' + sid) : ('/v1/catalog/' + sf + '/songs'), {
        query: useId ? { fields: 'name,artistName' } : { 'filter[isrc]': isrc, limit: '4' },
        timeout: budgetMs || 4000,
      }).then(function (res) {
        if (!res || !res.ok) { fail[sf] = (res && res.status) || 'err'; return null; }
        return res.text().then(function (t) { return JSON.parse(t); }).catch(function () { fail[sf] = 'json'; return null; });
      }).catch(function () { fail[sf] = 'net'; return null; });
      // 宿主不一定认 init.timeout，风控挂起时能一直不返回，自己兜一层
      return Promise.race([task, sleep((budgetMs || 4000) + 500).then(function () { return null; })]);
    }));
    var wantArtists = relayArtistKeys((function () {
      var a = [], ars = (item && item.artists) || [];
      for (var j = 0; j < ars.length; j++) {
        if (ars[j] && ars[j].name) a.push(ars[j].name);
        else if (typeof ars[j] === 'string') a.push(ars[j]);
      }
      return a;
    })());
    var hit = [], rest = [], seen = {}, arts = [], seenArt = {};
    var keepArt = function (nm) {
      var t = String(nm || '').trim();
      if (!t) return;
      var k = relayArtistKeys([t]).join('|');
      if (!k || seenArt[k]) return;
      seenArt[k] = 1;
      arts.push(t);
    };
    for (var s = 0; s < settled.length; s++) {
      var one = settled[s] && settled[s].data;
      var rows = (one && !Array.isArray(one) && one.attributes) ? [one] : (one || []);
      for (var r0 = 0; r0 < rows.length; r0++) {
        var at = (rows[r0] && rows[r0].attributes) || {};
        var name = String(at.name || '').trim();
        if (!name || seen[name]) continue;
        seen[name] = 1;
        // ISRC / catalog id 本身已经锁定「同一条录音」，各区标题都能当查询词；
        // 只是艺人名先认（各区艺术家名可能被本地化，1.3.5 那种硬过滤会把整条筛空）。
        var arKeys = relayArtistKeys([String(at.artistName || '')]);
        if (wantArtists.length && arKeys.length && relayArtistHit(wantArtists, arKeys)) hit.push(name);
        else rest.push(name);
        // 2.4.9：各区的艺人名（Jay Chou ↔ 周杰伦）也一起带回去，
        // 中文平台只认本地写法，只拿英文名当艺人键等于「本尊当面也不认识」。
        keepArt(at.artistName);
      }
    }
    // 2.4.10：汉字标题（国区/港区写法）排前面，拉丁/假名/谚文靠后；
    // 简体化后重复的只留一个——各区给「誰稀罕/谁稀罕/Who Cares」时，
    // 第一个就是中文平台最可能命中的那个查询词。
    // 5.0.4：到这一步还是一句汉字都没有（外区独有的曲目复制品换区全 404、或者这条
    // 压根没 isrc），就再问一次国区搜索：拿「本地标题 + 本地艺人」去国区目录搜，
    // 取 isrc 相同（强）或「艺人命中 + 时长差 ≤5 秒」的那条，它的名字就是国区写法。
    // 中文平台的曲名就是这一套，没有它去搜等于用罗马字/英文瞎猜。
    var hasHanNow = false;
    for (var hh = 0; hh < hit.length + rest.length; hh++) {
      var hTxt = hh < hit.length ? hit[hh] : rest[hh - hit.length];
      if (relayScriptClass(relayToSimplified(hTxt)) === 'han') { hasHanNow = true; break; }
    }
    if (!hasHanNow && String(nowSf || '') !== 'cn') {
      try {
        var sTitle = relayStripVersion(String((item && item.title) || '')).replace(/\s+/g, ' ').trim();
        var sArt = '';
        var sArs = (item && item.artists) || [];
        for (var sa0 = 0; sa0 < sArs.length; sa0++) {
          var sA0 = sArs[sa0];
          var sNm = (sA0 && sA0.name) || (typeof sA0 === 'string' ? sA0 : '');
          if (sNm) { sArt = String(sNm); break; }
        }
        if (sTitle) {
          var term0 = (sTitle + (sArt ? ' ' + sArt : '')).trim();
          // 国区先搜；国区搜不到（没上架 / 名字仍是外文）再用港区兜底，港区给繁体
          var sRows = [];
          var srchSfs = ['cn', 'hk'];
          for (var ss0 = 0; ss0 < srchSfs.length && !sRows.length; ss0++) {
            try {
              var sj0 = await api('/v1/catalog/' + srchSfs[ss0] + '/search', {
                quiet: true, timeout: 1200,
                query: { term: term0, types: 'songs', limit: '8' },
              });
              var rowsTry = (((sj0 || {}).results || {}).songs || {}).data || [];
              for (var rt0 = 0; rt0 < rowsTry.length; rt0++) {
                var rAt0 = rowsTry[rt0].attributes || {};
                var rIs0 = realIsrc(rAt0.isrc);
                var same0 = !!(isrc && rIs0 && rIs0 === String(isrc).toUpperCase());
                var ar0 = relayArtistHit(wantArtists, relayArtistKeys([String(rAt0.artistName || '')]));
                var ms0 = Number((item && (item.durationMs || (item.data && item.data.durationMs))) || 0);
                var dt1 = (ms0 > 0 && rAt0.durationInMillis) ? Math.abs(ms0 - rAt0.durationInMillis) : 0;
                var near1 = ms0 > 0 ? dt1 <= 5000 : true;
                if ((same0 || (ar0 && near1 && !!wantArtists.length)) &&
                  relayScriptClass(relayToSimplified(rAt0.name)) === 'han') { sRows = rowsTry; break; }
              }
            } catch (eSf0) { }
          }
          var wantMs0 = Number((item && (item.durationMs || (item.data && item.data.durationMs))) || 0);
          for (var sr0 = 0; sr0 < sRows.length; sr0++) {
            var sAt = sRows[sr0].attributes || {};
            var sIs = realIsrc(sAt.isrc);
            var sameI = !!(isrc && sIs && sIs === String(isrc).toUpperCase());
            var arHit0 = relayArtistHit(wantArtists, relayArtistKeys([String(sAt.artistName || '')]));
            var dt0 = (wantMs0 > 0 && sAt.durationInMillis) ? Math.abs(wantMs0 - sAt.durationInMillis) : 0;
            var near = wantMs0 > 0 ? dt0 <= 5000 : true;
            var ok0 = sameI || (arHit0 && near && !!wantArtists.length);
            if (!ok0) continue;
            var nm0 = String(sAt.name || '').trim();
            if (!nm0) continue;
            if (relayScriptClass(relayToSimplified(nm0)) !== 'han') continue;  // 只收汉字写法
            if (!seen[nm0]) { seen[nm0] = 1; hit.unshift(nm0); }
            keepArt(sAt.artistName);
            try {
              zhLearn(sIs || isrc, String(sRows[sr0].id || ''), nm0, sAt.artistName, sAt.albumName);
            } catch (eZc) { }
            try { lgWarn('AM 国区名：按名搜到「' + nm0 + '」（本地叫「' + sTitle + '」）'); } catch (eZc2) { }
            break;
          }
        }
      } catch (eCs) { }
    }
    var want2 = hit.concat(rest);
    var hanList = [], otherList = [], seenSimp = {};
    for (var wi = 0; wi < want2.length; wi++) {
      var nm = want2[wi];
      var sk = relayTitleKey(relayToSimplified(nm));
      if (sk && seenSimp[sk]) continue;
      if (sk) seenSimp[sk] = 1;
      if (relayScriptClass(relayToSimplified(nm)) === 'han') hanList.push(nm);
      else otherList.push(nm);
    }
    var out = hanList.concat(otherList).slice(0, 3);
    var artOut = arts.slice(0, 3);
    // 2.4.12：这一步已经知道「这条录音在国区/港区叫什么」，顺手存下来，
    // 下次它进列表就显示中文（不再为显示名单独发请求，避免撞 Apple 限流）。
    try {
      var zhN = '', zhA = '';
      for (var zi = 0; zi < out.length; zi++) {
        if (relayScriptClass(relayToSimplified(out[zi])) === 'han') { zhN = out[zi]; break; }
      }
      if (zhN) {
        for (var zj = 0; zj < artOut.length; zj++) {
          if (relayScriptClass(relayToSimplified(artOut[zj])) === 'han') { zhA = artOut[zj]; break; }
        }
        zhLearn(isrc, sid, zhN, zhA);
      }
    } catch (eZ) { }
    relayTitleMemo[memoKey] = { at: Date.now(), list: out.slice(), artists: artOut.slice() };
    var why = [];
    for (var fk in fail) { if (fail[fk]) why.push(fk + ' ' + fail[fk]); }
    relayLastTitleWhy = out.length ? '' : ((useId ? 'id ' + sid : 'ISRC ' + isrc) + '·' +
      (why.length ? why.join(' ') : '各区都无此条'));
    if (!out.length) {
      try {
        coda.log.info('relay: 跨区标题没取到（' + (useId ? 'id ' + sid : 'ISRC ' + isrc) + '）' +
          (why.length ? '·' + why.join(' ') : '·各区都无此条'));
      } catch (eT) { }
    }
    if (out.length) coda.log.info('relay: 跨区标题（' + (useId ? 'id ' + sid : 'ISRC ' + isrc) + '）', out.join(' ｜ '));
    return { titles: out, artists: artOut };
  }

  /** 跨区标题回来的是繁体（誰稀罕/超人不會飛），中文平台按简体召回才全 */
  function relayCrossQueryTitle(text) {
    return relayToSimplified(relayStripVersion(String(text || ''))).replace(/\s+/g, ' ').trim();
  }

  /** 把「本地写法 + 跨区标题」展开成多套可比的 want（原样返回时也能当查询词） */
  function relayExpandWant(want, extraTitles) {
    var texts = relayTitleVariants(want.title);
    for (var i = 0; i < (extraTitles || []).length; i++) {
      var more = relayTitleVariants(extraTitles[i]);
      for (var j = 0; j < more.length; j++) {
        if (texts.indexOf(more[j]) < 0) texts.push(more[j]);
      }
    }
    var out = [], seen = {};
    for (var t = 0; t < texts.length; t++) {
      var keys = relayKeys(texts[t]);
      if (!keys.length) continue;
      var sig = keys.join('|');
      if (seen[sig]) continue;
      seen[sig] = 1;
      var w = {};
      for (var p in want) { if (p !== 'variants') w[p] = want[p]; }
      w.title = texts[t];
      w.keys = keys;
      w.key = relayTitleKey(texts[t]);
      out.push(w);
    }
    return out;
  }

  /** AM 曲目 → 「要找的是哪首歌」：标题键、艺人键、时长、主艺人 */
  /** 4.6.2：从宿主给的曲目里取时长，durationMs / duration(秒) / ms / data 里都认一遍 */
  function relayItemDuration(item) {
    if (!item) return 0;
    var d = item.durationMs || item.duration || item.ms || item.lengthMs || item.durationInMillis || 0;
    if (!d && item.data) {
      d = item.data.durationMs || item.data.duration || item.data.ms || item.data.durationInMillis || 0;
    }
    return d || 0;
  }

  function relayWant(item) {
    var title = String((item && item.title) || '');
    if (!title) return null;
    var amArtists = [];
    var ars = (item && item.artists) || [];
    for (var i = 0; i < ars.length; i++) {
      if (ars[i] && ars[i].name) amArtists.push(ars[i].name);
      else if (typeof ars[i] === 'string') amArtists.push(ars[i]);
    }
    var albumName = '';
    if (item && item.album) {
      albumName = typeof item.album === 'string' ? item.album : String(item.album.name || '');
    }
    var keys = relayKeys(title);
    var albumKeys = relayKeys(albumName);
    var want = {
      title: title,
      key: keys[0] || '',
      keys: keys,
      albumKey: albumKeys[0] || '',
      artists: relayArtistKeys(amArtists),
      variants: null,
      artistCount: relayArtistCount(amArtists),
      // 4.6.2：别的平台的曲目交给这里时，时长不一定叫 durationMs（有的只给
      // duration 秒数、有的塞在 data 里）。只认 durationMs 时这些歌全被判「无时长」，
      // 匹配只能靠歌名+署名硬扛，命中率白白掉一截。几种常见写法都认。
      ms: relayMs(relayItemDuration(item)),
    };
    return want.key ? want : null;
  }

  var relayLastClose = '';
  // 3.4.6：候选 0 时先说清「我们要找的是什么」，再列「同名但被拒」的候选——
  // 只写「近似被拒 xxx」分不清是搜不到，还是搜到了别人的版本。
  var relayLastWantNote = '';
  var relayExactMiss = 0;
  var relayExactList = '';
  // 这条曲目拿到的跨区/多语言标题（只留前几个，写进 relay 用时那行，方便排查）
  var relayLastVariants = '';   // 上一次匹配里「标题沾边但被拒」的候选，失败时写进日志
  // 跨区标题为空时的原因（id/ISRC + 各区状态码），借 warn 行带出去
  var relayLastTitleWhy = '';

  /** 候选来自哪个源（日志/播放条文案统一用这里，别再写一串三元） */
  /** 播放条标签：非本尊录音统一标出来，歌名只是近似的再加「近似」 */
  function relayCoverLabel(cand) {
    if (!cand) return '';
    if (!cand.coverOnly) return '';
    return cand.coverFuzzy ? ' · 模糊·近似' : ' · 模糊';
  }

  function relayProviderName(p) {
    return p === 'netease' ? '网易云' : p === 'kuwo' ? '酷我' : p === 'qq' ? 'QQ 音乐'
      : p === 'kg' ? '酷狗' : p === 'migu' ? '咪咕' : p === 'qs' ? '汽水' : p;
  }

  /** 「有候选但拿不到播放地址」的按源计数，用来把失败原因说清楚 */
  var relayMissBy = {};
  var relayLastNetDead = false;   // 4.7.8：这一首各家搜索是不是全都没答上来
  /** 本次搜索每个源进了几条池（候选 0 时说明「是没搜到，还是搜到全被判掉」） */
  var relayPoolBy = {};
  var relayCrossScriptSkip = 0;
  var relayArtistSkip = 0;   // 2.4.13：署名不是本尊、被「模糊」拒掉的同曲候选数   // 因为「外文原曲 ↔ 中文翻唱」被否掉的候选数
  var relayLastCover = '';   // 标题/时长都对、只有署名人不是本尊的候选（多为同曲他人录音）
  // 1.3.6 起是「翻唱兜底」开关，1.6.9 起统一叫「模糊」（默认关）：
  // 打开后，原版确实无源时才放同曲的他人录音，播放条上标「· 模糊」，绝不当成原版悄悄放。
  // 1.6.9 口径统一：对外只有「模糊」一个开关，原来的「翻唱兜底」不再单独存在。
  //   关模糊 = 只放原版（准确匹配），开模糊 = 原版优先，没有就放同曲的他人录音。
  //   旧键 am-relay-cover 只留一次性迁移，不再写入。
  var RELAY_COVER_LEGACY_KEY = 'am-relay-cover:';

  function relayCoverOn() { return relayFuzzyOn(); }

  function relayMissNote() {    var parts = [];
    for (var k in relayMissBy) {
      if (!relayMissBy[k]) continue;
      parts.push(k + ' ' + relayMissBy[k] + ' 条');
    }
    if (!parts.length) return '';
    return parts.join('、') + '均为版权独占或仅试听';
  }

  /** 候选 0 时：每个源这次进了几条池 */
  function relayPoolNote() {
    var names = [['netease', '网易'], ['qq', 'QQ'], ['kuwo', '酷我'], ['migu', '咪咕'], ['kg', '酷狗']];
    var parts = [];
    for (var i = 0; i < names.length; i++) {
      parts.push(names[i][1] + (relayPoolBy[names[i][0]] || 0));
    }
    return parts.join('/');
  }

  /** 有候选但一条地址都没拿到时：通道各给了什么理由 */
  function relayAltNote() {
    var parts = [];
    for (var k in altWhy) {
      if (!Object.prototype.hasOwnProperty.call(altWhy, k)) continue;
      parts.push(k + ':' + altWhy[k]);
    }
    if (parts.length) return parts.join(' ');
    return '未问（候选都不是网易/QQ/酷我）';
  }

  /** 当前可用的源：免登录的四家 + 填了 QQ Cookie 才有 QQ（外区/外语原版最全的一家） */
  function relayProviderList() {
    // 4.1.0：YouTube Music 从池里摘掉——未登录取流一律「请登录，以便我们确认你不是聊天机器人」
    // （按出口 IP 风控，八种客户端都试过），宿主里又登不进 Google（拒绝嵌入式浏览器），
    // 留着它只会白花一次搜索、每次失败再写一行日志。空出来的那一档交给 B 站。
    var base = ['netease', 'migu', 'kuwo', 'kg'];
    try { if (qqCookie()) base.push('qq'); } catch (e) { }
    return base;
  }

  /** 一轮查询打到三个源上，按 provider:id 去重（多轮查询会撞到同一条）。
   *  1.4.5 提速：传了 want + softMs 时「先到先用」——攒够一条高置信候选（艺人+标题+时长都对）
   *  就不干等某个挂起的源；还在路上的源返回后仍会补进同一个结果数组，不影响兜底。 */
  // ---- 2.4.23：跨源搜索的短缓存 -------------------------------------------
  // 真机日志里「relay 搜索 461ms」之后紧跟一条「歌词 用时 1022ms」：放一首歌，
  // 插件先把「夜曲 周杰伦」「夜曲」拿到网易/酷狗/酷我/咪咕/QQ 各搜一遍，
  // 几秒后歌词那条链路又用完全相同的查询词再搜一遍——实测一轮 relay 25 个请求、
  // 紧随其后的歌词又发 12 个重复请求。同一句查询 90 秒内只问一次就够。
  var SEARCH_MEM = {};
  var SEARCH_MEM_TTL = 90 * 1000;
  var SEARCH_MEM_CAP = 256;
  function searchMemKey(provider, query) {
    return String(provider || '') + '|' + String(query || '').trim().toLowerCase();
  }
  /** 候选项跨调用共享会被原地改（relayRankPool 会写 .lenient），取出来一律复制一份 */
  function cloneCand(c) {
    var o = {};
    for (var k in c) {
      if (!Object.prototype.hasOwnProperty.call(c, k)) continue;
      var v = c[k];
      o[k] = Object.prototype.toString.call(v) === '[object Array]' ? v.slice() : v;
    }
    return o;
  }
  /** 空结果也记一笔，但只保 20 秒：紧跟着的那次歌词搜索能省请求，
   *  又不至于把「刚好这一下超时」记成「这歌没资源」而卡住半分钟。 */
  var SEARCH_MEM_EMPTY_TTL = 20 * 1000;
  function searchMemGet(key) {
    var e = SEARCH_MEM[key];
    if (!e) return null;
    if (Date.now() - (e.at || 0) > (e.ttl || SEARCH_MEM_TTL)) { delete SEARCH_MEM[key]; return null; }
    return e.rows;
  }
  function searchMemSet(key, rows) {
    var list = rows || [];
    SEARCH_MEM[key] = { at: Date.now(), rows: list.map(cloneCand),
      ttl: list.length ? SEARCH_MEM_TTL : SEARCH_MEM_EMPTY_TTL };
    var ks = Object.keys(SEARCH_MEM);
    if (ks.length > SEARCH_MEM_CAP) {
      for (var i = 0; i < ks.length - SEARCH_MEM_CAP; i++) delete SEARCH_MEM[ks[i]];
    }
  }

  // 4.7.8：「没找到」以前只写 info，导出的日志里根本没有这一行——真机上连续十次
  // 「没有找到同一首歌」，是搜索超时还是各源都回了 0 条，谁也说不清（info 不进日志文件）。
  // 现在按家记一笔：几条候选、还是这一家整个问崩了，失败时一句话说清。
  var relayProvStat = {};
  var RELAY_PROV_NAME = { netease: '网易云', migu: '咪咕', kuwo: '酷我', kg: '酷狗', qq: 'QQ', qs: '汽水' };
  function relayProvHit(name, n) {
    var st = relayProvStat[name] || (relayProvStat[name] = { n: 0, err: 0 });
    if (n < 0) st.err++;
    else st.n += n;
  }
  function relayProvNote(list) {
    var parts = [];
    var names = (list && list.length) ? list : relayProviderList();
    for (var i = 0; i < names.length; i++) {
      var nm = names[i];
      var st = relayProvStat[nm];
      var label = RELAY_PROV_NAME[nm] || nm;
      if (!st) { parts.push(label + ' 没轮上'); continue; }
      if (!st.n && st.err) parts.push(label + ' 问崩了');
      else if (!st.n) parts.push(label + ' 0 条');
      else parts.push(label + ' ' + st.n + ' 条' + (st.err ? '／崩 ' + st.err : ''));
    }
    return parts.join(' / ');
  }

  async function relayQueryPool(queries, timeoutMs, providers, want, softMs) {
    var list = (providers && providers.length) ? providers : relayProviderList();
    var seen = {}, out = [];
    var addRows = function (rows) {
      for (var i = 0; i < (rows || []).length; i++) {
        var c = rows[i];
        if (!c || !c.id) continue;
        var k = c.provider + ':' + c.id;
        if (seen[k]) continue;
        seen[k] = 1;
        out.push(c);
      }
    };
    var tasks = [];
    for (var q = 0; q < queries.length; q++) {
      for (var pv = 0; pv < list.length; pv++) {
        var name = list[pv];
        var memKey = searchMemKey(name, queries[q]);
        var memRows = searchMemGet(memKey);
        if (memRows) {                       // 90 秒内问过这一句：直接用，不再发请求
          addRows(memRows.map(cloneCand));
          continue;
        }
        var pr = name === 'netease' ? neteaseSearch(queries[q], timeoutMs)
          : name === 'kuwo' ? kuwoSearch(queries[q], timeoutMs)
          : name === 'kg' ? kgSearch(queries[q], timeoutMs)
          : name === 'qq' ? qqSearch(queries[q], timeoutMs)
          : name === 'qs' ? qsSearch(queries[q], timeoutMs)
          : miguSearch(queries[q], timeoutMs);
        tasks.push(pr.then((function (key, pname) {
          return function (rows) {
            searchMemSet(key, rows);
            relayProvHit(pname, (rows || []).length);
            addRows(rows);
          };
        })(memKey, name), (function (pname) {
          return function () { relayProvHit(pname, -1); };   // -1：这一家这一句问崩了（超时/风控/连不上）
        })(name)));
      }
    }
    var finished = false;
    var all = Promise.all(tasks).then(function () { finished = true; });

    if (want && softMs > 0) {
      var t0 = Date.now();
      var strongEnough = function () {
        for (var i = 0; i < out.length; i++) {
          try { if (relayScore(want, out[i]) >= 300) return true; } catch (e) { }
        }
        return false;
      };
      while (!finished && Date.now() - t0 < softMs) {
        if (strongEnough()) break;
        await Promise.race([all, relaySleep(100)]);
      }
      if (finished || strongEnough()) {
        all.catch(function () { });     // 剩下的源继续在后台补，别抛
        return out;
      }
    }
    await all;
    return out;
  }

  /** 给候选池打分排序，顺带记下「标题沾边但被拒」的几条供日志用 */
  function relayRankPool(want, pool) {
    var ranked = [];
    var close = [];
    for (var p = 0; p < pool.length; p++) {
      var sc = relayScore(want, pool[p]);
      if (sc >= 0) ranked.push({ cand: pool[p], score: sc });
      else {
        var ls = relayLenientScore(want, pool[p]);
        if (ls >= 0) {
          pool[p].lenient = true;
          ranked.push({ cand: pool[p], score: ls });
        } else {
          // 3.4.6：标题“完全一样”和“只是沾边”分开记。绝大多数「候选 0」其实是
          // 同名不同人（别人的版本），日志里必须把这条差别摆出来，否则看不出断在哪。
          if (relayKeyHit(want.keys, relayKeys(pool[p].title)) === 'exact') {
            relayExactMiss++;
            if (relayExactList.split(' ｜ ').length <= 4) {
              var dEx = (want.ms > 0 && pool[p].ms > 0) ? (Math.abs(want.ms - pool[p].ms) / 1000).toFixed(0) + 's差' : '时长未知';
              relayExactList = (relayExactList ? relayExactList + ' ｜ ' : '') + pool[p].provider + ':' +
                ((pool[p].artists || []).join('+') || '无署名') + '/' + Math.round((pool[p].ms || 0) / 1000) + 's(' + dEx + ')';
            }
          }
          var pk = relayTitleKey(pool[p].title);
          var nearTitle = !!(pk && want.key && (pk.indexOf(want.key) >= 0 || want.key.indexOf(pk) >= 0));
          if (nearTitle) {
            if (close.length < 3) {
              close.push(pool[p].provider + ':' + pool[p].title + '/' +
                (pool[p].artists || []).join('+') + '/' + Math.round((pool[p].ms || 0) / 1000) + 's');
            }
            // 标题对得上、时长也对得上，只有署名人不是本尊：这是翻唱/搬运号。
            // 我们不接（接了就让人听成别人唱的），但要在日志里说明白，
            // 否则用户看到别家音源「能放」会以为是我们匹配坏了。
            var dtc = (want.ms > 0 && pool[p].ms > 0) ? Math.abs(want.ms - pool[p].ms) : -1;
            if (!relayLastCover && dtc >= 0 && dtc <= 30000 && (pool[p].artists || []).length) {
              relayLastCover = (pool[p].artists || []).join('+') + '《' + pool[p].title + '》';
            }
          }
          // 翻唱兜底：开关打开才收候选，档位交给 relayCoverScore 判
          // （严格档 40 = 歌名对得上；模糊档 30 = 歌名近似也接，都在原版之后出声）
          if (relayCoverOn()) {
            var csc = relayCoverScore(want, pool[p]);
            if (csc >= 0) {
              var dupC = false;
              for (var rc = 0; rc < ranked.length; rc++) {
                if (ranked[rc].cand === pool[p]) { dupC = true; break; }
              }
              if (!dupC) {
                pool[p].coverOnly = true;
                pool[p].coverFuzzy = (csc < 40);
                pool[p].coverDiff = (want.ms > 0 && pool[p].ms > 0) ? Math.abs(want.ms - pool[p].ms) : 999999;
                if (!relayLastCover) {
                  relayLastCover = (pool[p].artists || []).join('+') + '《' + pool[p].title + '》';
                }
                ranked.push({ cand: pool[p], score: csc });
              }
            }
          }
        }
      }
    }
    relayLastClose = close.join(' ｜ ');
    var provRank = { netease: 0, qq: 1, migu: 2, kuwo: 3, kg: 4, ytm: 6 };
    var durGap = function (c) {
      if (!c) return 999999;
      if (c.coverOnly) return c.coverDiff || 999999;
      if (want.ms > 0 && c.ms > 0) return Math.abs(want.ms - c.ms);
      return 999999;
    };
    ranked.sort(function (x, y) {
      if (y.score !== x.score) return y.score - x.score;
      // 同档里先挑时长最接近的（差 1 秒的排差 40 秒的前面），
      // 时长一样再按音源优先级，避免两个源同一首歌来回跳
      var dx = durGap(x.cand), dy = durGap(y.cand);
      if (dx !== dy) return dx - dy;
      var px = provRank[x.cand && x.cand.provider], py = provRank[y.cand && y.cand.provider];
      if (px == null) px = 9;
      if (py == null) py = 9;
      return px - py;
    });
    // 诊断：候选池的档位分布（只在 debug 级可见，正式包不占日志）
    try {
      var diag = [];
      for (var dq = 0; dq < ranked.length && dq < 12; dq++) {
        var dc = ranked[dq].cand;
        diag.push((dc.coverOnly ? (dc.coverFuzzy ? 'F' : 'C') : 'O') + ranked[dq].score + ':' + dc.provider + '/' + dc.title);
      }
      coda.log.debug('relay 候选：' + diag.join(' | '));
    } catch (eD) { }
    return ranked;
  }

  /** 两源一起搜（带艺人一轮 + 只搜歌名一轮），按 relayScore 从高到低 */
  async function relayRanked(item, timeoutMs, budgetMs, providers, noCross, quick) {
    var started = Date.now();
    var budget = budgetMs || RELAY_SEARCH_BUDGET_MS;
    var want = relayWant(item);
    if (!want) return [];
    relayLastWantNote = 'AM 侧 ' + ((want.artists || []).join('+') || '无署名')
      + ' / ' + (want.ms > 0 ? Math.round(want.ms / 1000) + 's' : '无时长');
    relayExactMiss = 0;
    relayExactList = '';
    var primary = '';
    var ars = (item && item.artists) || [];
    for (var i = 0; i < ars.length; i++) {
      var a = ars[i];
      if (a && a.name) { primary = a.name; break; }
      if (typeof a === 'string' && a) { primary = a; break; }
    }
    var bare = relayToSimplified(relayStripVersion(want.title)).replace(/\s+/g, ' ').trim();
    // 标题本身不是汉字（美区/日区/韩区把中文歌、和几乎所有外语歌都写成拉丁/假名/
    // 谚文）时，中文平台对它的召回接近 0——美区日志里「候选 0」「候选 1」就是这么来的。
    var farScript = /^(latin|kana|hangul|cyrillic)$/.test(relayScriptClass(want.title) || '');
    // 4.6.7：不是 AM 自己的曲库条目（别的平台交进来、id 是 uuid/哈希、既没有
    // catalogId 也没有 ISRC）就别去问 Apple 的跨区标题——必然是空，只白花一次请求。
    var amOwned = noCross ? false : relayAmOwned(item);
    var titleTask = amOwned ? relayCrossMeta(item, 2600).catch(function () { return null; }) : null;
    var titlesFrom = function (v) { return (v && v.titles) || (Array.isArray(v) ? v : []); };

    var queries = relayBaseQueries(want, item).queries;

    // 2.4.9：第一轮查询立刻发出去（不为了换名字多等一秒），同时并行等跨区标题。
    // 跨区名到了、而且确实换了语言，就「同一时刻」追加一轮本地名查询；
    // 名字没变（英文歌在哪个区都叫英文）就什么都不追加，延迟和以前一样。
    var aliasName = relayArtistQueryAlias(primary);
    var aliasTask = aliasName
      ? neteaseSearch(bare + ' ' + relayToSimplified(aliasName), Math.min(timeoutMs || 2600, 2200)).catch(function () { return []; })
      : null;
    // 4.6.8：先只发「歌名 + 署名」这一条。裸歌名那条是救「署名写法不一样」的，
    // 而它每次都要按平台数再发一遍（4~5 家），等于一半请求都花在重复召回上。
    // 现在给第一条 300ms：已经拿到强候选（≥300 分）就不发裸名；给了 0 条或者
    // 全是弱候选才立刻补上。日志里那句「一轮 relay 25 个请求」就是这么省下来的。
    // 4.8.2：给别人平台的曲目当音源时，第一轮「等强候选」的 700ms 就是整首歌的地板
    // （真机《老街》搜索 710ms，其中 700ms 是这一等在等）——这类曲目压到 420ms。
    var poolTask = relayQueryPool([queries[0]], Math.min(timeoutMs || 2600, 2600), providers, want, quick ? 420 : 700);
    var tailTask = null;
    var startTail = function () {
      if (tailTask || queries.length < 2) return null;
      tailTask = relayQueryPool(queries.slice(1), Math.min(timeoutMs || 2600, 2200), providers, want, 600)
        .catch(function () { return []; });
      return tailTask;
    };
    var poolStrong = function (rows) {
      for (var i = 0; i < (rows || []).length; i++) {
        try { if (relayScore(want, rows[i]) >= 300) return true; } catch (e) { }
      }
      return false;
    };
    // 2.4.10：不再只在「标题不是汉字」时才换名字。除国区/港区外，任何区服都先按
    // 国区/港区的写法再比一遍——台区给繁体（誰稀罕）、美区给英文（Who Cares）、
    // 日韩区给罗马字，落到网易/酷狗/咪咕/酷我上都该按国区/港区那套名字去找。
    var sfNow = '';
    try { sfNow = await storefront(); } catch (eSf) { sfNow = ''; }
    var preferCross = !!titleTask && (farScript || (!!sfNow && !/^(cn|hk)$/.test(sfNow)));
    var crossMeta = null, crossQueries = [];
    if (preferCross && titleTask) {
      try {
        crossMeta = await Promise.race([titleTask, relaySleep(450).then(function () { return null; })]);
      } catch (eFar) { crossMeta = null; }
      if (crossMeta) {
        // 本地化艺人名并进「本尊」判定：酷狗/网易给的是「周杰伦」，
        // 只认 Jay Chou 会把这批原版全判成路人歌手（排序里最吃亏的就是这里）。
        var farArts = relayArtistKeys(crossMeta.artists || []);
        for (var fa = 0; fa < farArts.length; fa++) {
          if (want.artists.indexOf(farArts[fa]) < 0) want.artists = want.artists.concat([farArts[fa]]);
        }
        var farArtist = relayToSimplified(((crossMeta.artists || [])[0]) || primary || '');
        var seenQ = {};
        for (var sq = 0; sq < queries.length; sq++) seenQ[queries[sq]] = 1;
        // 本地标题本来就是汉字时只补汉字写法（国区/港区那套）；本地是外文才需要把
        // 中文名补进来。这样国区/港区的歌不会为了「英文名」白跑一轮搜索。
        var localHan = relayScriptClass(bare) === 'han';
        for (var cq = 0; cq < (crossMeta.titles || []).length && crossQueries.length < 4; cq++) {
          var ct = relayCrossQueryTitle(crossMeta.titles[cq]);
          if (!ct) continue;
          if (localHan && relayScriptClass(ct) !== 'han') continue;
          if (relayTitleKey(ct) === relayTitleKey(bare)) continue;   // 名字没变，不用再搜一遍
          var qa = farArtist ? (ct + ' ' + farArtist) : '';
          if (qa && !seenQ[qa]) { seenQ[qa] = 1; crossQueries.push(qa); }
          if (!seenQ[ct]) { seenQ[ct] = 1; crossQueries.push(ct); }
        }
      }
    }
    var poolEarly = await Promise.race([poolTask, relaySleep(300).then(function () { return null; })]);
    var pool = [];
    if (poolEarly && poolEarly.length && poolStrong(poolEarly)) {
      pool = poolEarly;                                  // 强候选到手，裸歌名那条不发了
    } else {
      startTail();
      var poolA = await poolTask;
      var poolB = tailTask ? await tailTask : [];
      pool = poolA || [];
      var seenP0 = {};
      for (var sp0 = 0; sp0 < pool.length; sp0++) seenP0[pool[sp0].provider + ':' + pool[sp0].id] = 1;
      for (var tp0 = 0; tp0 < (poolB || []).length; tp0++) {
        var kp0 = poolB[tp0].provider + ':' + poolB[tp0].id;
        if (seenP0[kp0]) continue;
        seenP0[kp0] = 1;
        pool.push(poolB[tp0]);
      }
    }
    if (crossQueries.length) {
      try {
        var poolX = await relayQueryPool(crossQueries, Math.min(1800, Math.max(900, (timeoutMs || 2600))),
          providers, want, 600);
        var seenX = {};
        for (var sx = 0; sx < pool.length; sx++) seenX[pool[sx].provider + ':' + pool[sx].id] = 1;
        var addedX = 0;
        for (var tx = 0; tx < poolX.length; tx++) {
          var kx = poolX[tx].provider + ':' + poolX[tx].id;
          if (seenX[kx]) continue;
          seenX[kx] = 1;
          pool.push(poolX[tx]);
          addedX++;
        }
        if (addedX) {
          try { coda.log.info('relay: 跨区名补搜「' + crossQueries[0] + '」补进 ' + addedX + ' 条候选'); } catch (eX) { }
        }
      } catch (eQX) { }
    }
    if (aliasTask) {
      try {
        var aliasRows = await aliasTask;
        if (aliasRows && aliasRows.length) {
          var seenA = {};
          for (var sa = 0; sa < pool.length; sa++) seenA[pool[sa].provider + ':' + pool[sa].id] = 1;
          var addedA = 0;
          for (var ta = 0; ta < aliasRows.length; ta++) {
            var keyA = aliasRows[ta].provider + ':' + aliasRows[ta].id;
            if (seenA[keyA]) continue;
            seenA[keyA] = 1;
            pool.push(aliasRows[ta]);
            addedA++;
          }
          if (addedA) {
            try { coda.log.info('relay: 别名补搜「' + aliasName + '」补进 ' + addedA + ' 条候选'); } catch (eA) { }
          }
        }
      } catch (eAlias) { }
    }
    // 跨区换名：内容区切到外区后，苹果给的是当地语言的标题（美区英文、日区日文、
    // 韩区韩文），而对方平台多半只有中文名。把这条录音在各区的名字取回来，
    // 任何一套名字对上就认，等于「不管在哪个区都同时按各区语言比一遍」。
    var ranked = relayRankPool(want, pool);
    // 4.6.3：五家常规平台连一条像样候选都没有时，再问一次汽水——它的独占曲
    // （新歌、说唱、网络热歌）在别家平台根本不存在，而它的四条链路一直挂在表里没人用。
    // 只有「空」的时候才问，常见歌的耗时一点没变。
    if (!ranked.length) {
      var qsLeft = budget - (Date.now() - started);
      if (qsLeft > 700) {
        try {
          var qsRows = await relayQueryPool(queries, Math.min(1600, qsLeft - 300), ['qs'], want, 400);
          if (qsRows && qsRows.length) {
            var seenQs = {}, addedQs = 0;
            for (var sqs = 0; sqs < pool.length; sqs++) seenQs[pool[sqs].provider + ':' + pool[sqs].id] = 1;
            for (var tqs = 0; tqs < qsRows.length; tqs++) {
              var kqs = qsRows[tqs].provider + ':' + qsRows[tqs].id;
              if (seenQs[kqs]) continue;
              seenQs[kqs] = 1;
              pool.push(qsRows[tqs]);
              addedQs++;
            }
            if (addedQs) {
              ranked = relayRankPool(want, pool);
              try { coda.log.info('relay: 别的平台都没找到，汽水补搜补进 ' + addedQs + ' 条候选'); } catch (eQsLog) { }
            }
          }
        } catch (eQs) { }
      }
    }
    // 只有「按本区标题排出来不够稳」时才等跨区标题：本地就有原版时不必多花这 1 秒
    if (!noCross && (!ranked.length || ranked[0].score < 340)) {
      var crossTitles = [];
      try {
        crossTitles = titlesFrom(await Promise.race([titleTask || Promise.resolve(null), relaySleep(1400).then(function () { return null; })]));
      } catch (eCross) { crossTitles = []; }
      try {
        var variants = relayExpandWant(want, crossTitles);
        if (variants.length > 1) {
          want.variants = variants;
          relayLastVariants = variants.slice(0, 3).map(function (v) { return v.title; }).join(' ｜ ');
          coda.log.info('relay: 标题变体 ' + variants.length + ' 套 · ' + relayLastVariants);
          ranked = relayRankPool(want, pool);
        } else {
          // 没换到名字：把「为什么没有」写进 warn 行（info 级在导出日志里看不到）
          relayLastVariants = '空(' + (relayLastTitleWhy || (crossTitles.length ? '只有原名' : '未返回')) + ')';
        }
      } catch (eVar) { }
    } else {
      if (titleTask) titleTask.catch(function () { });
    }

    // 第二轮回搜（跨语言的关键）：第一轮里「艺人命中、时长几乎一样、标题却是另一套
    // 文字」的候选，说明对方平台用的是译名/罗马字。拿它自己的标题、以及它带的
    // 译名/别名字段（网易 tns/alia、咪咕 translateName）再搜一次，就能把配对的那条
    // 捞出来；1.3.5 起再加上 ISRC 从港区/美区/台区换来的本地化标题。总共最多补 4 次。
    if ((!ranked.length || ranked[0].score < 300) && Date.now() - started < budget - 900) {
      var guess = [], seenG = {};
      var addGuess = function (text, withArtist) {
        var q1 = relayToSimplified(relayStripVersion(String(text || ''))).replace(/\s+/g, ' ').trim();
        if (!q1) return;
        if (withArtist && primary) q1 = q1 + ' ' + relayToSimplified(primary);
        if (seenG[q1]) return;
        seenG[q1] = 1;
        guess.push(q1);
      };
      for (var g = 0; g < pool.length && guess.length < 4; g++) {
        var c0 = pool[g];
        if (!c0 || !c0.title) continue;
        var dt0 = (want.ms > 0 && c0.ms > 0) ? Math.abs(want.ms - c0.ms) : 999999;
        if (dt0 > 3000) continue;
        if (!relayArtistHit(want.artists, relayArtistKeys((c0.artists || []).concat(c0.artistAliases || [])))) continue;
        if (!relayKeyHit(want.keys, relayKeys(c0.title))) addGuess(relayWiden(c0.title), true);
        var alts = c0.altTitles || [];
        for (var a3 = 0; a3 < alts.length && guess.length < 4; a3++) addGuess(alts[a3], true);
      }
      // ISRC 换标题是「网络里再走一圈」，等它 1.1 秒还没回来就先用手上的猜测开搜，
      // 不再干等 3.5 秒（这一条以前是接力慢的主因之一）。
      var isrcTitles = titlesFrom(await Promise.race([titleTask || Promise.resolve(null), relaySleep(1400).then(function () { return null; })]));
      // 跨区标题两种查法都要试：带本地艺人名（准）和不带（平台把原名改成本地写法时更宽）
      for (var t3 = 0; t3 < isrcTitles.length && guess.length < 4; t3++) {
        addGuess(isrcTitles[t3], true);
        if (guess.length < 4) addGuess(isrcTitles[t3], false);
      }
      if (guess.length) {
        var pool2 = await relayQueryPool(guess, Math.min(1800, Math.max(900, budget - (Date.now() - started))), providers);
        var seen2 = {};
        for (var s2 = 0; s2 < pool.length; s2++) seen2[pool[s2].provider + ':' + pool[s2].id] = 1;
        for (var t2 = 0; t2 < pool2.length; t2++) {
          var k2 = pool2[t2].provider + ':' + pool2[t2].id;
          if (seen2[k2]) continue;
          seen2[k2] = 1;
          pool.push(pool2[t2]);
        }
        ranked = relayRankPool(want, pool);
      }
    } else {
      if (titleTask) titleTask.catch(function () { });
    }
    // 2.4.25：记下每个源进了几条池，候选 0 时能分清「没搜到」和「搜到全被判掉」
    relayPoolBy = {};
    for (var pb = 0; pb < pool.length; pb++) {
      var pbk = pool[pb] && pool[pb].provider;
      if (!pbk) continue;
      relayPoolBy[pbk] = (relayPoolBy[pbk] || 0) + 1;
    }
    return ranked;
  }

  // ---- 额外解析通道（2.4.25） ----------------------------------------------
  // 原站（网易/QQ/酷我）经常「认得出来、就是不给地址」：VIP 独占、锁区、风控。
  // 这一层不改匹配（候选还是我们严格认过的那一条录音），只把它换成一条可播地址：
  // 拿候选在对方平台的 id 去问第三方解析通道，谁先给地址用谁。
  // 通道清单读公开配置（与第三方音源插件同源），只借它的通道顺序与限流说明，
  // 请求全部由本插件自己发；配置取不到就用下面这份兜底顺序。
  // 内置的音源脚本（原封不动，只做了字符串转义）。改它们就改这里。
  // 2.8.0 多带了一个「宇宙」：它在 QQ / 酷狗 / 网易 / 酷我 / 咪咕 五个平台都能直接给 FLAC，
  // 而且是无损优先；星海（网易最快、酷狗稳）、安妮（QQ 稳）、HYW（酷我无损快）各自补位。
  var LX_BUNDLE = [
    { id: "xinghai", label: "星海", z: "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" },
    { id: "anny", label: "安妮", z: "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" },
    { id: "yuzhou", label: "宇宙", z: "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" },
    { id: "hyw", label: "HYW", z: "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" },
    { id: "shiguang", label: "拾光", z: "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" },
    { id: "xingchen", label: "星尘", z: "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" },
    // 5.6.0：第十个内置源——「栖弦」（全平台多源聚合：QQ/网易/酷狗/酷我/咪咕，
    // 自带 SVIP 高音质与多子源打分路由）。脚本只在 musicUrl 动作上工作，
    // 与本插件既有通道同一套 lx 运行时，直接编进来即可。
    { id: "qixian", label: "栖弦", z: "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" },
    { id: "feichangdao", label: "非常刀", z: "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" },
  ];

  // ---- 内置音源解包（4.6.0）------------------------------------------------
  // 7 段 lx 脚本合计 26 万字节，直接写成字符串要占掉整个插件四分之一体积。
  // 改成 deflate + base64（压到 ~12 万字节），第一次要用到某个源时才解压一段，
  // 解压走下面那套现成的纯 JS inflate（酷狗 KRC 一直在用），单个源 3~6ms。
  var lxSrcCache = {};
  function lxSrcOf(def) {
    if (!def) return '';
    if (def.src) return def.src;
    if (!def.z) return '';
    var hit = lxSrcCache[def.id];
    if (hit != null) return hit;
    var out = '';
    try { out = u8ToStr(zlibInflate(b64Bytes(def.z))); } catch (e) { out = ''; }
    lxSrcCache[def.id] = out;
    return out;
  }

  // ---- 2.7.0：内置音源（洛雪 lx 格式的第三方音源脚本，直接编译进插件） --------
  // 以前要装「映匣」之类的插件、再读远端 tvbox 配置才有这些通道；现在脚本就在插件里，
  // 自己实现一个最小 lx 运行时（EVENT_NAMES / on / send / request / utils.buffer），
  // 播放时按「平台 → 通道」顺序问 musicUrl。
  // 2.8.0：通道按「音质优先」摆——先按无损问，谁给真无损用谁；都没有才退 320k。
  // 匹配仍然由本插件的 relayRanked 负责：先认出「同一条录音」，再让它换个地址。
  // 2.8.1：每平台按实测「先出真无损的那家」排前面，最多 4~5 条通道，
  // 免得一次播放扇出十几条请求互相抢带宽；星尘补 QQ/咪咕，非常刀补酷我的极高码率。
  // 4.9.0：这张表按「真网 34 家 × 4 首歌」的实测重排过一次（不是拍脑袋）：
  //   · 网易：只有一家给得出 24bit（2678~2914kbps），其余家是 777~1567 的 16bit → 它排第一。
  //   · 酷狗：同一家给 3394kbps，别家 773 → 也排第一。
  //   · 咪咕：只有一家给到 1466kbps（另几家只回 128k）→ 那家排第一。
  //   · 星尘 这一阵四首歌全超时（真机上也被连着冷却两次）→ 从先锋位挪到每块最后，等它活过来账本自己会把它提上去。
  var LX_ORDER = [
    // 5.6.0：新通道「栖弦」一律排在每家第 3 位——正常播歌时会全部一起问，
    // 连续快切时只问前两家（altFast 取 2），所以既不会把老通道挤掉，
    // 也不至于排到最后永远轮不到；真快真慢由下面的成绩账本自己调。
    ['qq', 'yuzhou'], ['qq', 'anny'], ['qq', 'qixian'], ['qq', 'shiguang'], ['qq', 'xingchen'],
    ['kg', 'yuzhou'], ['kg', 'anny'], ['kg', 'qixian'], ['kg', 'xinghai'], ['kg', 'xingchen'],
    ['netease', 'yuzhou'], ['netease', 'xinghai'], ['netease', 'qixian'], ['netease', 'anny'], ['netease', 'shiguang'], ['netease', 'xingchen'],
    ['kuwo', 'kw'], ['kuwo', 'feichangdao'], ['kuwo', 'qixian'], ['kuwo', 'hyw'], ['kuwo', 'yuzhou'], ['kuwo', 'anny'],
    // 4.6.4：咪咕原来只有 4 条。实测（真网探针）能给咪咕 flac 的只有星海(≈300ms)和拾光(≈870ms)，
    // 星尘给无效地址、宇宙无链接、HYW 调度 502、非常刀全失败 —— 好用的排前面，
    // 剩下的留在尾部当廉价兜底（失败也就几十毫秒）。
    ['migu', 'shiguang'], ['migu', 'xinghai'], ['migu', 'qixian'], ['migu', 'yuzhou'], ['migu', 'xingchen'],
    ['migu', 'hyw'], ['migu', 'feichangdao'],
    // 4.6.4：汽水这四条链路一直空着。实测星海四档都能出（128k/320k/flac/master 四个地址互不相同），
    // 宇宙只给 128k，HYW 那边 qs 通道没启用、非常刀全失败，所以按实测成功率排序。
    ['qs', 'xinghai'], ['qs', 'yuzhou'], ['qs', 'hyw'], ['qs', 'feichangdao'],
  ];
  // 4.6.9：通道动态排序。上面那张表是手写的，只反映写表那天的实测；真网里谁快谁慢
  // 是浮动的（限速、调度、区域、时段）。这里记每家的即时成绩：出过地址就记一次耗时
  // 的滑动平均、失败记一笔（成功一次抵一笔失败，别让一次抖动压死一家）。排序时
  // 只在**同一个平台内部**调换——跨平台先问谁本来就没意义，通道是按平台过滤的。
  var lxPerf = lxHealth;        // 4.7.2：与健康度同一张表（键都是「平台:通道」）
  var LX_STATIC_STEP = 400;     // 静态表里相邻两名的差距：实测比它快多少才越过前一名
  var LX_PERF_PENALTY = 900;    // 一次失败的折算（约等于「比静态表慢两名」）
  // 4.7.0：这本账要跨重启。不然每次开插件都从零学，头几首还是按手写表乱撞。
  // 每条只有三个小整数，最多 20 条，JSON 不到 1KB。
  var LX_PERF_DISK_KEY = 'lx_chan_perf';
  var LX_PERF_DROP_FAILS = 4;   // 一次都没成功过、还失败了 4 次：这轮干脆别问它，省一条超时
  var LX_DEAD_RETRY_MS = 30 * 60 * 1000;   // 判成死路也只冷处理半小时，到点给它一次翻身机会
  var lxPerfLoaded = false;
  var lxPerfDirty = false;
  var lxPerfTimer = null;

  /** 4.7.1：账本按「平台 + 通道」分开记。同一家通道在网易和咪咕本来就不是一条路
   *  （搜的是不同库、拉的是不同签名），合并记会把一头的快和另一头的慢搅在一起。
   * 平台上不给（老数据、认不出的名字）就退回按通道名记。 */
  function lxPerfKey(pf, ch) {
    return (pf ? (String(pf) + ':') : '') + String(ch || '');
  }

  /** 这家通道在这个平台上是不是「已知的死路」——从来没出过地址、失败累计到阈值。
   *  4.7.2：加半小时的重试窗口，免得「账本说死路」和「冷却已到期该重试」互相顶着，
   *  让一家其实已经恢复的通道永远排不上队。 */
  function lxHopeless(pf, ch) {
    var p = lxPerf[lxPerfKey(pf, ch)];
    if (!p || p.ok || p.fail < LX_PERF_DROP_FAILS) return false;
    if (p.at && (Date.now() - p.at) >= LX_DEAD_RETRY_MS) return false;   // 到点了，再给它一次机会
    return true;
  }

  function lxPerfSave() {
    lxPerfDirty = true;
    if (lxPerfTimer) return;
    try {
      lxPerfTimer = setTimeout(function () {
        lxPerfTimer = null;
        if (!lxPerfDirty) return;
        lxPerfDirty = false;
        try {
          var out = {}, n = 0;
          for (var ch in lxPerf) {
            if (!Object.prototype.hasOwnProperty.call(lxPerf, ch)) continue;
            var p = lxPerf[ch];
            if (!p) continue;
            // 时间戳是 13 位毫秒，不能用 |0 收（会溢出成负数），老老实实 Math.round
            out[ch] = {
              ok: p.ok | 0, fail: p.fail | 0, ms: Math.round(Number(p.ms) || 0),
              nf: p.nf | 0, until: Math.round(Number(p.until) || 0), at: Math.round(Number(p.at) || 0),
            };
            if (p.why) out[ch].why = String(p.why).slice(0, 24);
            if (++n >= 40) break;
          }
          coda.storage.set(LX_PERF_DISK_KEY, JSON.stringify(out));
        } catch (eW) { }
      }, 1500);
    } catch (eT) { lxPerfTimer = null; }
  }

  function lxPerfLoad() {
    if (lxPerfLoaded) return;
    lxPerfLoaded = true;
    try {
      var raw = coda.storage.get(LX_PERF_DISK_KEY, '');
      if (!raw) return;
      var o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      for (var ch in o) {
        if (!Object.prototype.hasOwnProperty.call(o, ch)) continue;
        var p = o[ch];
        if (!p || typeof p !== 'object') continue;
        // 认不出的键一律不信：'平台:通道' 两段都要对得上，或者干脆是老的裸通道名
        var parts = String(ch).split(':');
        var okCh = LX_LABEL[parts[parts.length - 1]];
        var okPf = parts.length < 2 || parts[0] === 'qs' || !!LX_NAME[parts[0]];
        if (!okCh || !okPf) continue;
        lxPerf[ch] = {
          ok: Math.max(0, Number(p.ok) || 0),
          fail: Math.max(0, Math.min(6, Number(p.fail) || 0)),
          ms: Math.max(0, Number(p.ms) || 0),
          nf: Math.max(0, Math.min(9, Number(p.nf) || 0)),
          until: Math.max(0, Number(p.until) || 0),      // 冷却截止时间按绝对时间存，重启后照样有效
          at: Math.max(0, Number(p.at) || 0),
          why: p.why ? String(p.why).slice(0, 24) : '',
        };
      }
    } catch (eR) { }
  }
  function lxPerfMark(pf, ch, ok, ms) {
    if (!ch) return;
    var pk = lxPerfKey(pf, ch);
    var p = lxPerf[pk] || (lxPerf[pk] = { ok: 0, fail: 0, ms: 0 });
    if (ok) {
      var v = Math.max(30, Number(ms) || 0);
      p.ms = p.ms ? Math.round(p.ms * 0.6 + v * 0.4) : v;
      p.ok++;
      if (p.fail) p.fail--;
    } else {
      p.fail = Math.min(6, (p.fail || 0) + 1);
    }
    p.at = Date.now();
    lxPerfSave();
  }
  /** 同一平台内的排序分：静态位置打底，实测快的往前挪、失败过的往后压。 */
  function lxPerfScore(pf, ch, staticIdx) {
    var p = lxPerf[lxPerfKey(pf, ch)];
    var base = staticIdx * LX_STATIC_STEP;
    if (!p) return base;
    var speed = p.ok ? (Math.max(0, p.ms) - 600) : 0;   // 600ms 视作「跟静态表一样快」
    return base + speed + p.fail * LX_PERF_PENALTY;
  }
  var LX_LABEL = { xinghai: '星海', hyw: 'HYW', anny: '安妮', yuzhou: '宇宙', shiguang: '拾光', xingchen: '星尘', feichangdao: '非常刀', qixian: '栖弦', kw: '酷我直连' };
  var LX_NAME = { netease: 'wy', qq: 'tx', kg: 'kg', kuwo: 'kw', migu: 'mg', qs: 'qs' };
  var LX_TIMEOUT_MS = 5600;      // 单通道预算：酷我无损要 3 秒，别再卡在 4.2s
  var LX_PROBE_MS = 2600;        // 拿到地址后验一下能不能播、有多重
  var LX_QUALITY_STEP_MS = 700;  // 无损还没回来时，多久后同时开 320k 那条腿
  var LX_LOW_KBPS = 64;          // 低于这个码率当「试听片段 / 死链」丢掉
  var LX_HI_KBPS = 600;          // 高于这个码率当无损（真 FLAC 都在 850+）
  // 4.9.0：同为「无损」标签，重量能差 3~4 倍。实测（真网 34 家对照）：
  //   网易 一家给 2678~2914kbps，其余家只给 777~1567；酷狗 一家 3394，其余 773。
  // 以前第一条无损到手就交卷，于是「母带」经常是 773kbps 那条 16bit 的。
  // 既然重量还差一截、而那家重的已经发出去了，就多等一小会儿把它接住。
  var LX_HEAVY_KBPS = 2000;      // 到这个码率就算「重的那条」，不必再等
  var LX_HEAVY_WAIT_MS = 220;    // 等重的那条最多等多久
  // 4.9.1：要的是母带，抢地址这一枪以前 150ms 就交卷（用的是 320k 那条），母带常常只差 0.2~0.3 秒
  // 就落在「先交能播的」后面，用户看到的就是「期望母带、实际标准」。
  // 4.9.3：直接读宿主源码（AudioSourceResolver.QualityRace.window = 6 秒）确认——宿主拿到「没到期望档」
  // 的答案并不会立刻收，还会再等整整 6 秒看有没有更好的；给脚本的取流超时也有 25 秒。原先按「只等 1.2 秒」
  // 收卷，是自己把自己卡死了。现在把等待放进宿主真实的窗口里：母带那条腿还在跑就等它，最多等到进门后 5.4 秒
  // （比宿主的 6 秒提前 0.6 秒交卷，留出脚本回话的余量）。
  var LX_MASTER_WAIT_MS = 5400;  // 要母带时，最多等到进门第几毫秒（含搜索那一段）
  var lxSlots = null;
  var lxBootTask = null;

  /** 4.6.3：音源脚本自带的「更新检查 / 连通性自检 / 取出口 IP」跟取流毫无关系，
   *  每启动一次就白打 8 个请求（星海 7 个、HYW 1 个），星海那 5 个探测还要干等 3.5 秒超时。
   *  这里直接短路：更新检查回 404（脚本按「没有新版本」静默收场），
   *  根路径探测也回 404（脚本只写一行日志，本来就不影响初始化）。 */
  function lxSelfCheckUrl(url) {
    var u = String(url || '');
    if (/\/api\/releases\?/.test(u)) return true;                  // HYW 更新检查
    if (/\/lx\/(?:versionh2|vers)\.php/.test(u)) return true;      // 星海 更新检查
    if (/\/ip\.php(?:$|[?#])/.test(u)) return true;                // 星海 取出口 IP（只喂给日志）
    if (/^https?:\/\/[^\/?#]+\/?(?:[?#].*)?$/.test(u)) return true; // 裸域名 = 连通性探测
    return false;
  }

  var lxConPatched = false;
  /** 5.0.0：给每段 lx 脚本注一份「静音 console」——脚本用 new Function 执行，
   *  形参 console 会在它的整个作用域里遮蔽全局 console，比改全局对象更确定
   *  （实测改全局 console 的方法在宿主里不生效，HYW / 非常刀 的行照样透出去）。 */
  var lxScriptConsole = null;
  function lxMakeScriptConsole() {
    if (lxScriptConsole) return lxScriptConsole;
    var real = (typeof console !== 'undefined' && console) ? console : null;
    var innerRe = /^\[(?:拾光|HYWmusic|安妮独家音源|非常刀)(?:\s|\])/;
    var strOf = function (args) {
      var s = '';
      try {
        for (var i = 0; i < args.length; i++) s += (i ? ' ' : '') + (typeof args[i] === 'string' ? args[i] : String(args[i]));
      } catch (eS) { return ''; }
      return s;
    };
    var noise = function (s) {
      if (!s) return false;
      if (s.indexOf('[星海连通性]') >= 0) return true;
      if (innerRe.test(s)) return true;
      var t = s.replace(/^(\[[^\]]*\]\s*)+/, '');
      return t.indexOf('检查更新:') === 0
        || t.indexOf('当前已是最新版本') === 0
        || t.indexOf('更新检查失败') === 0;
    };
    var pass = function (level) {
      return function () {
        var s = strOf(arguments);
        if (noise(s)) return;
        try { if (real && typeof real[level] === 'function') real[level].apply(real, arguments); } catch (eP) { }
      };
    };
    lxScriptConsole = { log: pass('log'), info: pass('info'), warn: pass('warn'), error: pass('error'), debug: pass('debug') };
    return lxScriptConsole;
  }
  /** 4.6.3：把被短路掉的那几个自检请求对应的日志一并吞掉，
   *  否则用户日志里永远躺着「星海连通性 …」「检查更新: …」这种没用的行。 */
  function lxConsoleFilter() {
    try {
      if (lxConPatched) return;
      var real = (typeof console !== 'undefined' && console) ? console : null;
      if (!real) return;
      // 5.0.0：内置 lx 脚本自己的细粒度日志——拾光内部 4 档音质 × 多后端的逐行 WARN、
      // 末尾那条把全部失败拼一行的超长 ERROR，以及 HYW / 安妮 / 非常刀的内部行。宿主 relay 层
      // 已有高层总结（「relay 用时」「内置源→赢家」「连续 N 次没连上先冷却」），脚本自己的
      // logBuffer 也留了完整 300 条（可 __coconutLog.dump() 导出），逐条透传到日志页只会刷屏。
      var innerRe = /^\[(?:拾光|HYWmusic|安妮独家音源|非常刀)(?:\s|\])/;
      var noise = function (args) {
        var s = '';
        try {
          for (var i = 0; i < args.length; i++) s += (i ? ' ' : '') + (typeof args[i] === 'string' ? args[i] : String(args[i]));
        } catch (eS) { return false; }
        if (s.indexOf('[星海连通性]') >= 0) return true;
        if (innerRe.test(s)) return true;
        var t = s.replace(/^(\[[^\]]*\]\s*)+/, '');
        return t.indexOf('检查更新:') === 0
          || t.indexOf('当前已是最新版本') === 0
          || t.indexOf('更新检查失败') === 0;
      };
      var wrap = function (fn) {
        return function () {
          if (noise(arguments)) return;
          try { return fn.apply(real, arguments); } catch (eW) { }
        };
      };
      var keys = ['log', 'info', 'warn', 'error', 'debug'];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (typeof real[k] !== 'function') continue;
        try { real[k] = wrap(real[k]); } catch (eM) { }
      }
      lxConPatched = true;
    } catch (eC) { }
  }

  /** lx 运行时里的 request：转给宿主的 net.fetch，形状按 lx 约定回 (err, {statusCode, headers, body}) */
  function lxHostRequest(url, options, callback) {
    if (lxSelfCheckUrl(url)) {          // 4.6.3：自检类请求不出网
      try { if (callback) callback(null, { statusCode: 404, statusMessage: '', headers: {}, body: '' }); } catch (eSC) { }
      return;
    }
    var o = options || {};
    var headers = {};
    for (var hk in (o.headers || {})) {
      if (Object.prototype.hasOwnProperty.call(o.headers, hk)) headers[hk] = o.headers[hk];
    }
    var method = String(o.method || 'GET').toUpperCase();
    var body = o.body;
    if (o.form && body == null) {
      method = method === 'GET' ? 'POST' : method;
      var parts = [];
      for (var fk in o.form) {
        if (!Object.prototype.hasOwnProperty.call(o.form, fk)) continue;
        parts.push(encodeURIComponent(fk) + '=' + encodeURIComponent(String(o.form[fk] == null ? '' : o.form[fk])));
      }
      body = parts.join('&');
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (body != null && typeof body !== 'string') {
      try { body = JSON.stringify(body); } catch (eB) { body = String(body); }
    }
    var tmo = Math.max(1200, Math.min(Number(o.timeout) || 9000, 12000));
    relayFetch(url, { method: method, headers: headers, body: body, timeout: tmo }).then(function (r) {
      if (!callback) return;
      if (!r.status) { callback(r.error || new Error('network'), null); return; }
      var hs = {};
      try {
        var src = r.headers || {};
        for (var hk2 in src) {
          if (Object.prototype.hasOwnProperty.call(src, hk2)) hs[String(hk2).toLowerCase()] = String(src[hk2] == null ? '' : src[hk2]);
        }
      } catch (eHS) { }
      // 老宿主不一定给 headers 里的 content-length，兜上 relayFetch 已经单独取好的两条
      if (!hs['content-length'] && r.length) hs['content-length'] = String(r.length);
      if (!hs['content-range'] && r.range) hs['content-range'] = String(r.range);
      if (!hs['location'] && r.location) hs['location'] = String(r.location);
      callback(null, { statusCode: r.status, statusMessage: '', headers: hs, body: r.text || '' });
    })['catch'](function (e) {
      if (callback) callback(e || new Error('network'), null);
    });
  }

  // ---- 4.7.4：补上 lx 运行时的 crypto -------------------------------------
  // 内置脚本里有两条（一条走网关签名、一条走 eapi 加密）直接调 utils.crypto.md5 /
  // aesEncrypt，而我们这个最小运行时只实现了 buffer —— 于是它们在真机上必挂：
  // 「失败 1ms · undefined is not an object (evaluating 'utils.crypto.md5')」。
  // 宿主的 utils.crypto 不可依赖（不同版本给的东西不一样），干脆自带纯 JS 实现：
  // md5 用于各家签名，AES（128/192/256，ECB/CBC）用于要 eapi 加密的那一套。
  var AES_SBOX = [
    0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
    0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
    0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
    0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
    0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
    0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
    0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
    0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
    0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
    0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
    0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
    0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
    0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
    0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
    0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
    0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16,
  ];
  var AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

  function aesXtime(b) { return ((b << 1) ^ ((b & 0x80) ? 0x1b : 0)) & 0xff; }
  function aesMul(a, b) {
    var out = 0;
    while (b) { if (b & 1) out ^= a; a = aesXtime(a); b >>= 1; }
    return out & 0xff;
  }
  function aesExpandKey(key, nk, nr) {
    var w = [], i, t0, t1, t2, t3, tmp;
    for (i = 0; i < nk; i++) w[i] = [(key[4 * i] || 0), (key[4 * i + 1] || 0), (key[4 * i + 2] || 0), (key[4 * i + 3] || 0)];
    for (i = nk; i < 4 * (nr + 1); i++) {
      t0 = w[i - 1][0]; t1 = w[i - 1][1]; t2 = w[i - 1][2]; t3 = w[i - 1][3];
      if (i % nk === 0) {
        tmp = t0;
        t0 = AES_SBOX[t1] ^ AES_RCON[(i / nk) - 1];
        t1 = AES_SBOX[t2]; t2 = AES_SBOX[t3]; t3 = AES_SBOX[tmp];
      } else if (nk > 6 && i % nk === 4) {
        t0 = AES_SBOX[t0]; t1 = AES_SBOX[t1]; t2 = AES_SBOX[t2]; t3 = AES_SBOX[t3];
      }
      w[i] = [w[i - nk][0] ^ t0, w[i - nk][1] ^ t1, w[i - nk][2] ^ t2, w[i - nk][3] ^ t3];
    }
    return w;
  }
  function aesEncBlock(inb, w, nr) {
    var s = inb.slice(0), i, r, t, a0, a1, a2, a3;
    function addRound(k) {
      for (var c = 0; c < 4; c++) {
        s[4 * c] ^= w[k + c][0]; s[4 * c + 1] ^= w[k + c][1];
        s[4 * c + 2] ^= w[k + c][2]; s[4 * c + 3] ^= w[k + c][3];
      }
    }
    addRound(0);
    for (r = 1; r <= nr; r++) {
      for (i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];                       // SubBytes
      t = s.slice(0);                                                        // ShiftRows（列主序）
      s[0] = t[0]; s[1] = t[5]; s[2] = t[10]; s[3] = t[15];
      s[4] = t[4]; s[5] = t[9]; s[6] = t[14]; s[7] = t[3];
      s[8] = t[8]; s[9] = t[13]; s[10] = t[2]; s[11] = t[7];
      s[12] = t[12]; s[13] = t[1]; s[14] = t[6]; s[15] = t[11];
      if (r !== nr) {                                                        // MixColumns
        for (var c2 = 0; c2 < 4; c2++) {
          a0 = s[4 * c2]; a1 = s[4 * c2 + 1]; a2 = s[4 * c2 + 2]; a3 = s[4 * c2 + 3];
          s[4 * c2] = aesMul(a0, 2) ^ aesMul(a1, 3) ^ a2 ^ a3;
          s[4 * c2 + 1] = a0 ^ aesMul(a1, 2) ^ aesMul(a2, 3) ^ a3;
          s[4 * c2 + 2] = a0 ^ a1 ^ aesMul(a2, 2) ^ aesMul(a3, 3);
          s[4 * c2 + 3] = aesMul(a0, 3) ^ a1 ^ a2 ^ aesMul(a3, 2);
        }
      }
      addRound(4 * r);
    }
    return s;
  }
  function lxToBytes(v) {
    if (v == null) return [];
    if (typeof v === 'string') {
      var str = v, out = [];
      try { str = unescape(encodeURIComponent(v)); } catch (eU) { str = v; }
      for (var i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
      return out;
    }
    if (typeof v.length === 'number') {
      var arr = [];
      for (var j = 0; j < v.length; j++) arr.push((v[j] == null ? 0 : v[j]) & 0xff);
      return arr;
    }
    if (typeof v.byteLength === 'number') {
      var u8 = new Uint8Array(v), b = [];
      for (var k = 0; k < u8.length; k++) b.push(u8[k]);
      return b;
    }
    return [];
  }
  function lxBytesToBuf(bytes) {
    try {
      var out = new Uint8Array(bytes.length);
      for (var i = 0; i < bytes.length; i++) out[i] = bytes[i] & 0xff;
      return out.buffer;
    } catch (eB) { return bytes; }
  }
  /** lx 的 utils.crypto.aesEncrypt(data, mode, key, iv)：mode 形如 'aes-128-ecb' / 'cbc' */
  function lxAesEncrypt(data, mode, key, iv) {
    var m = String(mode || 'aes-128-cbc').toLowerCase();
    var useCbc = m.indexOf('cbc') >= 0;
    var keyB = lxToBytes(key);
    var nk = keyB.length === 16 ? 4 : keyB.length === 24 ? 6 : keyB.length === 32 ? 8 : 4;
    if (keyB.length !== nk * 4) { while (keyB.length < nk * 4) keyB.push(0); keyB = keyB.slice(0, nk * 4); }
    var nr = nk + 6;
    var w = aesExpandKey(keyB, nk, nr);
    var buf = lxToBytes(data);
    // PKCS7 补位（和 crypto-js 默认一致）
    var pad = 16 - (buf.length % 16);
    for (var p = 0; p < pad; p++) buf.push(pad);
    var prev = useCbc ? lxToBytes(iv) : null;
    if (useCbc && (!prev || prev.length !== 16)) prev = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var out = [];
    for (var o = 0; o < buf.length; o += 16) {
      var blk = buf.slice(o, o + 16);
      if (useCbc) for (var x = 0; x < 16; x++) blk[x] ^= prev[x];
      var enc = aesEncBlock(blk, w, nr);
      if (useCbc) prev = enc.slice(0);
      for (var y = 0; y < 16; y++) out.push(enc[y]);
    }
    return lxBytesToBuf(out);
  }
  function lxMd5(input) {
    var bytes = lxToBytes(input);
    var n = bytes.length;
    var words = [];
    for (var i = 0; i < n; i++) words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << ((i % 4) * 8));
    words[n >> 2] = (words[n >> 2] || 0) | (0x80 << ((n % 4) * 8));
    var lenWords = (((n + 8) >> 6) + 1) * 16;
    for (var k = 0; k < lenWords; k++) if (words[k] == null) words[k] = 0;
    words[lenWords - 2] = (n * 8) | 0;
    words[lenWords - 1] = Math.floor(n / 536870912) | 0;
    var a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
    var S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    var K = [], j2;
    for (j2 = 0; j2 < 64; j2++) K[j2] = Math.floor(Math.abs(Math.sin(j2 + 1)) * 4294967296) | 0;
    function rl(x, cnt) { return (x << cnt) | (x >>> (32 - cnt)); }
    for (var off = 0; off < lenWords; off += 16) {
      var oa = a, ob = b, oc = c, od = d;
      for (var g = 0; g < 64; g++) {
        var f, gg;
        if (g < 16) { f = (b & c) | (~b & d); gg = g; }
        else if (g < 32) { f = (d & b) | (~d & c); gg = (5 * g + 1) % 16; }
        else if (g < 48) { f = b ^ c ^ d; gg = (3 * g + 5) % 16; }
        else { f = c ^ (b | ~d); gg = (7 * g) % 16; }
        var tmp = d;
        d = c; c = b;
        b = (b + rl((a + f + K[g] + words[off + gg]) | 0, S[g])) | 0;
        a = tmp;
      }
      a = (a + oa) | 0; b = (b + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0;
    }
    var hex = '';
    [a, b, c, d].forEach(function (v) {
      for (var x = 0; x < 4; x++) {
        var by = (v >>> (x * 8)) & 0xff;
        hex += (by < 16 ? '0' : '') + by.toString(16);
      }
    });
    return hex;
  }
  function lxRandomBytes(n) {
    var out = new Uint8Array(Math.max(1, Number(n) || 1));
    for (var i = 0; i < out.length; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }

  function lxB64Enc(s) {
    try {
      if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(String(s))));
    } catch (e) { }
    return String(s);
  }

  /** 依次把脚本塞进同一个运行时；每段脚本的 on('request') 各自记在自己槽位里 */
  function lxBoot() {
    if (lxSlots) return lxSlots;
    lxConsoleFilter();
    var slots = {};
    var cur = null;
    var rt = {
      EVENT_NAMES: { request: 'request', inited: 'inited', updateAlert: 'updateAlert' },
      env: 'desktop',
      version: '2.0.0',
      currentScriptInfo: { name: '', description: '', version: '', author: '', homepage: '', rawScript: '' },
      request: lxHostRequest,
      utils: {
        buffer: {
          from: function (v, enc) {
            try { return typeof v === 'string' ? v : String(v == null ? '' : v); } catch (e) { return ''; }
          },
          bufToString: function (buf, enc) {
            var s = String(buf == null ? '' : buf);
            if (enc === 'base64') return lxB64Enc(s);
            return s;
          },
          buf2str: function (buf, enc) {
            var s = String(buf == null ? '' : buf);
            return enc === 'base64' ? lxB64Enc(s) : s;
          },
          str2b64: function (s) { return lxB64Enc(s); },
          b64Decode: function (s) {
            try { return decodeURIComponent(escape((typeof atob === 'function' ? atob(String(s)) : String(s)))); } catch (e) { return String(s); }
          },
        },
        // 4.7.4：脚本真正要的两样——md5（各家签名）和 aesEncrypt（eapi 加密）。
        // 以前这里只有 buffer，脚本一调就抛「undefined is not an object」，整条通道白问。
        crypto: {
          md5: lxMd5,
          aesEncrypt: lxAesEncrypt,
          randomBytes: lxRandomBytes,
        },
      },
      on: function (ev, fn) {
        if (ev === 'request' && cur) cur.handler = fn;
      },
      send: function (ev, data) {
        if (ev === 'inited' && cur) cur.inited = data;
      },
    };
    try { globalThis.lx = rt; } catch (eLx0) { }
    var lxCon = lxMakeScriptConsole();
    for (var i = 0; i < LX_BUNDLE.length; i++) {
      var def = LX_BUNDLE[i];
      var srcNow = lxSrcOf(def);
      if (!srcNow) continue;
      var slot = { id: def.id, label: def.label, handler: null, inited: null, sources: [] };
      slots[def.id] = slot;
      cur = slot;
      try {
        (new Function('console', srcNow))(lxCon);
      } catch (eB2) {
        try { lgWarn('内置源：' + def.label + ' 启动失败（' + String((eB2 && eB2.message) || eB2).slice(0, 40) + '）'); } catch (eB3) { }
      }
      try {
        if (slot.inited && slot.inited.sources) slot.sources = Object.keys(slot.inited.sources);
      } catch (eB4) { }
    }
    cur = null;
    lxSlots = slots;
    return slots;
  }

  function lxEnsureBoot() {
    if (lxSlots) return lxSlots;
    if (!lxBootTask) {
      lxBootTask = new Promise(function (resolve) {
        try { setTimeout(function () { resolve(lxBoot()); }, 10); } catch (e) { resolve(lxBoot()); }
      });
    }
    return lxBootTask;
  }

  /** 候选 → lx 的 musicInfo：各平台脚本认的字段名不一样，这里按源分别拼 */
  function lxInfoOf(srcName, cand) {
    if (!cand) return null;
    var title = String(cand.title || '');
    var singer = (cand.artists || []).join('/');
    var album = String(cand.album || '');
    var ms = Number(cand.ms) || 0;
    var sec = ms ? Math.round(ms / 1000) : 0;
    var id = String(cand.id || '');
    if (!id) return null;
    if (srcName === 'wy') return { id: id, songmid: id, name: title, singer: singer, albumName: album, duration: sec, source: 'netease' };
    if (srcName === 'tx') {
      var mid = String(cand.mediaMid || cand.media_mid || id);
      return { songmid: id, media_mid: mid, strMediaMid: mid, songid: cand.songid, name: title, singer: singer, albumName: album, interval: sec, duration: sec };
    }
    if (srcName === 'kg') return { hash: id, album_id: cand.albumId || '', album_audio_id: cand.albumAudioId || '', name: title, singer: singer, albumName: album, duration: sec };
    if (srcName === 'kw') return { id: id, rid: id, musicrid: id, name: title, singer: singer, albumName: album, duration: sec };
    if (srcName === 'mg') return { copyrightId: String(cand.copyrightId || ''), songId: id, id: id, albumId: String(cand.albumId || ''), name: title, singer: singer, albumName: album, duration: sec };
    // 4.6.3：汽水。各家脚本认的字段名不同，id / songmid / trackId / meta.qs.id 全给一遍
    if (srcName === 'qs') return { id: id, songmid: id, trackId: id, item_id: id, name: title, singer: singer, albumName: album, duration: sec, meta: { qs: { id: id } } };
    return null;
  }

  /** 脚本回的地址可能是字符串、{url}、{data:{url}}，甚至带 code 包一层 */
  function lxRawUrl(v) {
    if (!v) return '';
    var raw = typeof v === 'string' ? v
      : (v.url || (v.data && v.data.url) || (typeof v.data === 'string' ? v.data : '') || v.link || '');
    return String(raw == null ? '' : raw).trim();
  }
  /** 一个地址的候选形态：先 https（iOS 播放器不吃 http），再保留原样的 http 兜底 */
  function lxUrlVariants(raw) {
    var out = [];
    var s0 = String(raw || '').trim();
    if (!s0) return out;
    if (s0.indexOf('//') === 0) s0 = 'https:' + s0;
    var up = altUrlOf(s0);
    if (up) out.push(up);
    if (/^http:\/\//i.test(s0) && out.indexOf(s0) < 0) out.push(s0);
    return out;
  }

  /**
   * 拿到地址再验一次：有些通道给的是「解析服务」的链接/被污染的域名，实际打不开。
   * 3.4.4：返回 {ok, status, url} 而不是真假——「打不开（网络/白名单）」和
   * 「服务器明确拒了（410/403/404）」要分开处理：前者还能赌播放器原生取流，
   * 后者就是把死链交给宿主去撞墙（日志里 source=official 的 HTTP 410 就是这么来的）。
   * 而且第二腿按播放器身份（AppleCoreMedia + Range）再叩一次，酷我这类的
   * 判定挂在 UA 上，用插件的 UA 探出来的「能播」不可信。
   */
  /** 5.0.0：这些域名的 HEAD 会秒回 200、真去拉流却一个字节都不给（整轨 12 秒后宿主报
   *  「连接超时」，还连带宿主把整个插件排除掉重解一次）。凡是地址落在这些中转/API 域名上，
   *  验链就必须真读 1KB，读不到就不认。 */
  var LX_PROXY_STREAM_HOST = /(?:^|\.)(?:kxwa\.top|haitangw\.(?:cc|net)|zddyr\.top|oiapi\.net|nxinxz\.com|wwwweb\.top|bzxhkj\.com|aa\.cab|cyapi\.top|s01s\.cn|vkeys\.cn|gdstudio\.xyz)$|^\d{1,3}(?:\.\d{1,3}){3}$/;
  function lxHostOf(url) {
    var m = /^https?:\/\/([^\/?#:]+)/i.exec(String(url || ''));
    return m ? m[1].toLowerCase() : '';
  }

  async function lxProbeDetail(url, tmo) {
    var budget = Math.max(900, Math.min(Number(tmo) || LX_PROBE_MS, LX_PROBE_MS));
    var seen = 0;
    try {
      var head = await relayFetch(url, { method: 'HEAD', timeout: budget, aux: true });
      // 4.7.7：HEAD 顺手就把大小带回来（content-length），别等下面 lxMeta 再叩一次同一颗头。
      if (head.status >= 200 && head.status < 400) {
        var hHost = lxHostOf(url);
        if (hHost && LX_PROXY_STREAM_HOST.test(hHost)) {
          // 中转域名：HEAD 活得不算活，真读 1KB 才算
          try {
            var pre = await relayFetch(url, {
              method: 'GET',
              headers: { 'Range': 'bytes=0-1023', 'Accept': '*/*', 'User-Agent': RELAY_UA_PLAYER },
              timeout: Math.min(1600, budget),
              aux: true,
              binary: true,
            });
            var gotBytes = pre && pre.bytes ? pre.bytes.length : 0;
            if (!(pre.status >= 200 && pre.status < 400) || !gotBytes) {
              return { ok: false, status: -1, url: url, bytes: 0 };
            }
            return { ok: true, status: pre.status, url: url, bytes: lxRangeTotal(pre.range) || Number(head.length) || 0 };
          } catch (ePre) {
            return { ok: false, status: -1, url: url, bytes: 0 };
          }
        }
        return { ok: true, status: head.status, url: url, bytes: Number(head.length) || 0 };
      }
      seen = head.status || 0;
      if (head.status && head.status !== 405 && head.status !== 403) {
        return { ok: false, status: head.status, url: url, bytes: 0 };
      }
    } catch (eH) { }
    try {
      var got = await relayFetch(url, {
        method: 'GET',
        headers: { 'Range': 'bytes=0-1023', 'Accept': '*/*', 'User-Agent': RELAY_UA_PLAYER },
        timeout: budget,
        aux: true,
      });
      if (got.status >= 200 && got.status < 400) {
        // 206 的 content-length 只是这一小段的长度，真身大小在 content-range 的斜杠后面
        var total = lxRangeTotal(got.range || got.length);
        return { ok: true, status: got.status, url: url, bytes: total };
      }
      seen = got.status || seen;
    } catch (eG) { }
    return { ok: false, status: seen, url: url, bytes: 0 };
  }

  /** 「bytes 0-1023/6713375」→ 6713375；没有 total 就当 0 */
  function lxRangeTotal(v) {
    var s = String(v == null ? '' : v);
    var m = /\/(\d+)\s*$/.exec(s);
    if (m) return Number(m[1]) || 0;
    if (/^\d+$/.test(s)) {             // 传进来的是 content-length
      var n = Number(s) || 0;
      return n > 4096 ? n : 0;         // 1024/2048 那种是这段的长度，不是整条
    }
    return 0;
  }

  /** 同 lxPickPlayable，但把「为什么不算活」带出来（status=0 表示根本没连上） */
  async function lxPickPlayableDetail(raw, tmo) {
    var list = lxUrlVariants(raw);
    if (!list.length) return { ok: false, status: 0, url: '' };
    var last = { ok: false, status: 0, url: '' };
    for (var i = 0; i < list.length; i++) {
      last = await lxProbeDetail(list[i], tmo);
      if (last && last.ok) return last;
    }
    return last;
  }

  /** 地址的真身：大小。宿主只回 content-length，FLAC 900k / 320k mp3 320k 一眼分得开 */
  async function lxMeta(url, tmo) {
    var budget = Math.max(900, Math.min(Number(tmo) || LX_PROBE_MS, LX_PROBE_MS));
    var out = { ok: false, bytes: 0 };
    try {
      var head = await relayFetch(url, { method: 'HEAD', timeout: budget, aux: true });
      if (head.status >= 200 && head.status < 400) {
        out.ok = true;
        out.bytes = Number(head.length) || 0;
        if (out.bytes) return out;
      } else if (head.status && head.status !== 403 && head.status !== 405) {
        return out;
      }
    } catch (eH) { }
    try {
      var got = await relayFetch(url, { method: 'GET', headers: { 'Range': 'bytes=0-2047' }, timeout: budget, aux: true });
      out.ok = got.status >= 200 && got.status < 400;
      out.bytes = out.bytes || Number(got.length) || 0;
    } catch (eG) { out.ok = false; }
    return out;
  }

  /** 码率 → 音质档。量不出大小就按请求档位算，别把无损写成 320k */
  function lxTierOfKbps(kbps, asked) {
    if (kbps) {
      if (kbps >= LX_HI_KBPS) return 'lossless';
      if (kbps >= 200) return 'exhigh';
      if (kbps >= LX_LOW_KBPS) return 'standard';
      return '';
    }
    if (asked === '128k') return 'standard';
    return (asked === 'flac' || asked === 'flac24bit') ? 'lossless' : 'exhigh';
  }

  /** 问一个通道要地址；失败抛错，错误文案会进「用时」行。type 是 lx 的 flac / 320k */
  // 5.0.0：同一通道同一首歌同一音质的在途问询合并成一次。真机上 prefetch 与实际播放
  //（或宿主切档重试）两个 resolve 会在几十毫秒内各问一次，各自跑完整 4 档×多后端、各刷
  // 一整套日志。在途共享同一个 promise，结果/失败都复用，省请求、省超时、从源头消除重复。
  var lxAskInflight = {};
  function lxAsk(chName, cand, type, tmo, durSec) {
    var want = type === 'flac24bit' ? 'flac24bit' : (type === 'flac' ? 'flac' : (type === '128k' ? '128k' : '320k'));
    var key = chName + ':' + LX_NAME[cand && cand.provider] + ':' + String((cand && cand.id) || '') + ':' + want;
    if (lxAskInflight[key]) return lxAskInflight[key];
    var p = Promise.resolve().then(function () { return lxAskRaw(chName, cand, type, tmo, durSec); });
    // 每个调用方拿独立浅拷贝：下游 fire 会回写 hit.tier，别让两个 resolve 互相串改。
    var shared = p.then(function (v) { delete lxAskInflight[key]; return Object.assign({}, v); },
      function (e) { delete lxAskInflight[key]; throw e; });
    lxAskInflight[key] = shared;
    return shared;
  }
  async function lxAskRaw(chName, cand, type, tmo, durSec) {
    var slots = await lxEnsureBoot();
    var slot = slots[chName];
    var label = LX_LABEL[chName] || chName;
    if (!slot) throw new Error(label + '未内置');
    if (!slot.handler) throw new Error(label + '没启动');
    var srcName = LX_NAME[cand && cand.provider];
    if (!srcName) throw new Error('平台不支持');
    var info = lxInfoOf(srcName, cand);
    if (!info) throw new Error('缺 id');
    var want = type === 'flac24bit' ? 'flac24bit' : (type === 'flac' ? 'flac' : (type === '128k' ? '128k' : '320k'));
    var budget = Math.max(1200, Math.min(Number(tmo) || LX_TIMEOUT_MS, LX_TIMEOUT_MS));
    var askP = Promise.resolve().then(function () {
      return slot.handler({ action: 'musicUrl', source: srcName, info: { musicInfo: info, type: want } });
    });
    var got = await new Promise(function (resolve, reject) {
      var done = false;
      try {
        setTimeout(function () { if (!done) { done = true; reject(new Error(label + '超时')); } }, budget);
      } catch (eT) { }
      askP.then(function (v) { if (!done) { done = true; resolve(v); } }, function (e) { if (!done) { done = true; reject(e); } });
    });
    var raw = lxRawUrl(got);
    if (!raw) throw new Error(label + '没地址');
    var pick = await lxPickPlayableDetail(raw, Math.min(budget, LX_PROBE_MS));
    var url = (pick && pick.ok) ? pick.url : '';
    // 验链失败不硬判死刑：宿主没放行的域名（plugin.json hosts）也会表现为「打不开」，
    // 但播放器自己是原生取流，照样能播。所以退回 https 形态先给出去，日志里标一句。
    var unverified = false;
    if (!url) {
      // 3.4.4：但「服务器明确拒了」（410/403/404）是另一回事——那不是我们打不开，
      // 是这条链接就是死的。以前照样交给宿主，宿主 0.5 秒后报 HTTP 410、
      // 界面弹「音质切换失败，已恢复原音源」，用户以为整首歌坏了。
      // 现在直接当这一家没带地址，让同一平台的下一个通道接着问。
      // 只对「这条链接就是没了」的码判死：400/404/410/451。
      // 401/403 留着照旧放行——不少 CDN 只是不认插件的 UA，播放器原生取流还能播。
      var st = (pick && pick.status) || 0;
      // status -1：中转域名 HEAD 回了 200、真读 1KB 一个字节都没有（5.0.0）。
      // 这种链接交给宿主只会干等十几秒再报「连接超时」，还连累宿主把整个插件排除掉重解——
      // 直接当这一家没带地址，让同一平台的下一个通道接着问。
      if (st === -1 || st === 400 || st === 404 || st === 410 || st === 451) {
        throw new Error(label + (st === -1 ? '地址拉不动' : '地址被拒 ' + st));
      }
      var vs = lxUrlVariants(raw);
      url = vs[0] || '';
      unverified = true;
      // 4.6.6：这家给了地址但验不过，以前每家写一行「某家 给的地址没验过（url…）」，
      // 一首歌能连刷三四行。改成记账，轮到汇总时一行说完。
      lxUnverified[label] = (lxUnverified[label] || 0) + 1;
    }
    if (!url) throw new Error(label + '没地址');
    // 量一下这份文件有多重，判断它到底是无损还是 320k
    // 4.7.7：验链那一步的 HEAD 已经把 content-length 带回来了，这里就别再叩一遍同一颗头
    //（真机上一首歌对同一个 CDN 发 7 个请求，其中两个就是这一对重复的 HEAD）。
    var meta = { ok: unverified, bytes: 0 };
    if (!unverified) {
      var preBytes = (pick && pick.bytes) || 0;
      meta = preBytes > 4096 ? { ok: true, bytes: preBytes } : await lxMeta(url, Math.min(budget, LX_PROBE_MS));
    }
    var kbps = meta.bytes && durSec ? Math.round(meta.bytes * 8 / durSec / 1000) : 0;
    var tier = lxTierOfKbps(kbps, want);
    if (!tier) throw new Error(label + '只给了片段(' + kbps + 'k)');
    var hi = altHi(tier);
    return {
      url: url, tier: tier, kbps: kbps, ch: label, bytes: meta.bytes,
      format: hi ? 'flac' : 'mp3',
      bitrate: kbps ? kbps * 1000 : (hi ? 900000 : 320000),
    };
  }

  var ALT_LABEL = LX_LABEL;
  var altWhy = {};      // 通道 → 本次失败原因（写进「用时」行，省得只知道没地址）
  var altLastBy = '';   // 本次命中的通道

  /** 4.6.3：记一次通道的健康账。ok=true 清零（能出地址就是活的）。 */
  function lxHealthMark(pf, ch, reason, ok) {
    if (!ch) return;
    var h = lxHealth[lxPerfKey(pf, ch)] || (lxHealth[lxPerfKey(pf, ch)] = { ok: 0, fail: 0, ms: 0, nf: 0, until: 0, why: '' });
    if (ok) {
      if (h.until) {
        try { coda.log.info('内置源：' + (LX_LABEL[ch] || ch) + ' 恢复（冷却结束，重新入列）'); } catch (eR) { }
      }
      h.nf = 0; h.until = 0; h.why = '';
      // 能出地址就说明这条路通了：共享冷却和这家通道在别的平台上的冷却一起解掉。
      // 反过来说，超时那几次是网络层的事，一家通了就没必要让它在别的平台继续罚站。
      try {
        var suf = ':' + String(ch || '');
        for (var hk in lxHealth) {
          if (!Object.prototype.hasOwnProperty.call(lxHealth, hk)) continue;
          if (hk !== suf && hk.slice(-suf.length) !== suf) continue;
          var hh = lxHealth[hk];
          if (!hh) continue;
          hh.until = 0; hh.nf = 0; hh.why = '';
        }
      } catch (eG2) { }
      lxPerfSave();
      return;
    }
    var msg = String(reason || '');
    if (!LX_NET_ERR.test(msg)) { h.nf = 0; return; }   // 曲目问题，不算这个源的账
    h.nf = (h.nf || 0) + 1;
    h.why = msg.slice(0, 24);
    h.at = Date.now();
    if (h.nf >= LX_COOL_FAILS && !(h.until > Date.now())) {
      h.until = Date.now() + LX_COOL_MS;
      h.nf = 0;
      // 4.7.6：连不上是网络层的事，跟曲目来自哪个平台无关。真机上同一家通道在
      // 一个平台冷却 10 分钟，五分钟后换个平台又被问、又连挂 3 次，等于白等三次超时。
      // 这里同时写一条共享冷却（键 '*'），各平台的账本仍旧各记各的。
      try {
        var gKey = lxPerfKey('*', ch);
        var gHit = lxHealth[gKey] || (lxHealth[gKey] = { ok: 0, fail: 0, ms: 0, nf: 0, until: 0, why: '' });
        gHit.until = h.until; gHit.why = h.why; gHit.at = Date.now(); gHit.nf = 0;
      } catch (eG) { }
      try {
        lgWarn('内置源：' + (LX_LABEL[ch] || ch) + ' 连续 ' + LX_COOL_FAILS + ' 次没连上（' +
          h.why + '），先冷却 ' + Math.round(LX_COOL_MS / 60000) + ' 分钟');
      } catch (eW) { }
    }
    lxPerfSave();
  }

  /** 这个通道在这个平台上是不是正在冷却期 */
  function lxCooling(pf, ch) {
    var now = Date.now();
    var h = lxHealth[lxPerfKey(pf, ch)];
    if (h && h.until && h.until > now) return true;
    if (pf === '*') return false;
    var g = lxHealth[lxPerfKey('*', ch)];     // 4.7.6：任平台判定的连不上，这一轮都不问
    return !!(g && g.until && g.until > now);
  }

  function altOrder() {
    lxPerfLoad();     // 4.7.0：上次运行的账先捞回来，第一首就按它排
    var qqOff = false;
    try { qqOff = !qqCookie(); } catch (eQ) { }
    // 4.6.3：没登 QQ 就没有 QQ 候选，链路表里那 5 条纯属摆设，直接不进这一轮
    // 3.4.4：上一条死链是谁给的，谁就在本平台内排最后——同一家再给一次多半还是同一批死签名
    var groups = {}, seq = [];
    for (var i = 0; i < LX_ORDER.length; i++) {
      var ent = LX_ORDER[i];
      if (!ent) continue;
      if (qqOff && ent[0] === 'qq') continue;
      if (!groups[ent[0]]) { groups[ent[0]] = []; seq.push(ent[0]); }
      groups[ent[0]].push(ent);
    }
    var out = [];
    for (var g = 0; g < seq.length; g++) {
      var list = [];
      for (var j = 0; j < groups[seq[g]].length; j++) {
        var e2 = groups[seq[g]][j];
        var demoted = !!(altDemote && e2[1] === altDemote);
        list.push({ ent: e2, i: j, s: (demoted ? 1e9 : 0) + lxPerfScore(seq[g], e2[1], j) });
      }
      // 同分保持静态顺序（sort 稳定，但显式比一次 i 更稳）
      list.sort(function (a, b) { return (a.s - b.s) || (a.i - b.i); });
      for (var k = 0; k < list.length; k++) out.push(list[k].ent);
    }
    return out;
  }

  /** 通道回的地址一律升 https：iOS 播放器不吃 http */
  function altUrlOf(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (s.indexOf('//') === 0) s = 'https:' + s;
    if (!/^https?:\/\//i.test(s)) return '';
    return s.replace(/^http:\/\//i, 'https://');
  }
  function altFailReason(err) {
    var msg = String((err && err.message) || 'error');
    return msg.slice(0, 28);
  }

  // ---- 酷我直连（5.4.0 第九个内置源）--------------------------------------
  // 5.4.0：低档位（128k/320k）最容易踩的坑不是「没源」，而是**源太快但不能听**——
  // 网易云直连 0.6 秒就回一条艺人不同的同名录音（替代版，听着就是伴奏），抢在
  // 有正版曲库的 LX 通道（1.1~1.8 秒）前面定案。所以低档要补一条**又快又是原版**
  // 的腿：酷我 antiserver 免登录、免 Referer、免中转，一次请求就回整曲 mp3。
  // 真网实测（2026-12）：URL 秒回（0.2~0.5s），HEAD 200、128kbps、5.6MB/352s，
  // 播放器原生取流直接能播；同一个 rid 问 128k / 320k 都给对应档，无损档不给（快失败，
  // 交给 LX 通道）。它只在平台是酷我时才有意义（要 rid）。
  var KW_ANTI = 'https://antiserver.kuwo.cn/anti.s';
  var KW_HEADERS = { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://www.kuwo.cn/' };
  async function kwDirectUrl(rid, br, tmo) {
    var budget = Math.max(900, Math.min(Number(tmo) || 2200, 2600));
    var u = KW_ANTI + '?type=convert_url&format=mp3&response=url&br=' +
      (br >= 320000 ? '320kmp3' : '128kmp3') + '&rid=MUSIC_' + encodeURIComponent(String(rid));
    var r = await relayFetch(u, { timeout: budget, headers: KW_HEADERS });
    if (!r || r.status < 200 || r.status >= 400) return '';
    var txt = String((r && (r.text || r.body)) || '').trim();
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(txt)) return '';
    return altUrlOf(txt);
  }
  /** 酷我直连这一条腿：type 只吃 128k / 320k，flac 类直接快失败省一次请求 */
  async function kwDirectAsk(cand, type, tmo, durSec) {
    var rid = String((cand && cand.id) || '');
    if (!/^\d+$/.test(rid)) throw new Error('酷我直连缺 id');
    // 实测：同一个 rid 问 320k 只回一个 4KB 的壳（要登录），问 128k 才是整曲。
    // 所以这条腿只做低档，别的档位当场收手，不发请求、不占预算。
    if (type !== '128k') throw new Error('酷我直连只做 128k');
    var want = type === '128k' ? '128k' : '320k';
    var raw = await kwDirectUrl(rid, want === '128k' ? 128000 : 320000, tmo);
    if (!raw) throw new Error('酷我直连没地址');
    var pick = await lxPickPlayableDetail(raw, Math.min(Math.max(900, Number(tmo) || 2200), LX_PROBE_MS));
    var url = (pick && pick.ok) ? pick.url : '';
    var st = (pick && pick.status) || 0;
    if (!url && (st === -1 || st === 400 || st === 404 || st === 410 || st === 451)) {
      throw new Error('酷我直连地址被拒 ' + st);
    }
    if (!url) url = lxUrlVariants(raw)[0] || '';
    if (!url) throw new Error('酷我直连没地址');
    // 码率按文件大小估（和 LX 通道同一套判档），量不出就按请求档位算
    var bytes = (pick && pick.bytes) || 0;
    if (!(bytes > 4096)) {
      var meta = await lxMeta(url, Math.min(Math.max(900, Number(tmo) || 2200), LX_PROBE_MS));
      bytes = (meta && meta.bytes) || 0;
    }
    var kbps = bytes && durSec ? Math.round(bytes * 8 / durSec / 1000) : (want === '128k' ? 128 : 320);
    var tier = lxTierOfKbps(kbps, want);
    if (!tier) throw new Error('酷我直连只给了片段(' + kbps + 'k)');
    return {
      url: url, tier: tier, kbps: kbps, ch: LX_LABEL.kw, bytes: bytes,
      format: altHi(tier) ? 'flac' : 'mp3',
      bitrate: kbps ? kbps * 1000 : 128000,
    };
  }

  // 2.8.0：通道表扩到四个内置脚本；每个通道只负责「给地址」，挑哪条由 altStream 决定
  var altChannels = {
    xinghai: function (cand, type, tmo, dur) { return lxAsk('xinghai', cand, type, tmo, dur); },
    hyw: function (cand, type, tmo, dur) { return lxAsk('hyw', cand, type, tmo, dur); },
    anny: function (cand, type, tmo, dur) { return lxAsk('anny', cand, type, tmo, dur); },
    yuzhou: function (cand, type, tmo, dur) { return lxAsk('yuzhou', cand, type, tmo, dur); },
    shiguang: function (cand, type, tmo, dur) { return lxAsk('shiguang', cand, type, tmo, dur); },
    xingchen: function (cand, type, tmo, dur) { return lxAsk('xingchen', cand, type, tmo, dur); },
    feichangdao: function (cand, type, tmo, dur) { return lxAsk('feichangdao', cand, type, tmo, dur); },
    kw: function (cand, type, tmo, dur) { return kwDirectAsk(cand, type, tmo, dur); },
  };

  /** 无损这一类：16-bit flac、24-bit flac、母带都算同一档 */
  function altHi(tier) {
    return tier === 'lossless' || tier === 'hires' || tier === 'jymaster';
  }
  /** 音质档排名：无损/24bit > 320k > 128k */
  function altRank(tier) {
    return altHi(tier) ? 3 : tier === 'exhigh' ? 2 : tier === 'standard' ? 1 : 0;
  }

  /**
   * 一条候选换地址（2.8.0 音质优选）：
   *   1) 同平台的通道全部并行按「无损」问；
   *   2) 700ms 还没无损，就把同一批通道按 320k 再问一遍兜底；
   *   3) 谁给的无损先到就定案；只有 320k 时，再等 900ms 看有没有无损，没有就用它。
   * 只认 netease/qq/kuwo/kg/migu 五种候选——通道要的是对方平台的 id。
   */
  async function altStream(cand, deadline, wantHi, want, wantTier, quick, stopRef) {
    // 4.8.4：这一轮只要有人把地址交上去了，其余候选/通道立刻收工。
    // 真机日志里「请求 79 个（上限 64）」多出来的那十几个，全是拿到地址以后还在空转的腿。
    var stopNow = function () { return !!(stopRef && stopRef.stop); };
    if (stopNow()) return null;          // 4.8.4：这一轮已经有人交卷了，连问都不问
    var platform = cand && cand.provider;
    if (platform !== 'netease' && platform !== 'qq' && platform !== 'kuwo' && platform !== 'kg' && platform !== 'migu' && platform !== 'qs') return null;
    var id = String((cand && cand.id) || '');
    if (!id) return null;
    // 4.6.3：没登 QQ 时 QQ 的取流接口基本不给结果，别为它白跑一轮
    if (platform === 'qq') {
      var okQQ = false;
      try { okQQ = !!qqCookie(); } catch (eQQ) { }
      if (!okQQ) return null;
    }
    var order = altOrder();
    var all = [], jobs = [];
    for (var i = 0; i < order.length; i++) {
      var ent = order[i];
      if (!ent || ent[0] !== platform) continue;
      var ch = ent[1];
      if (!altChannels[ch] || all.indexOf(ch) >= 0) continue;
      // 5.4.0：酷我直连只做 128k（320k 那个接口只回 4KB 的壳），别的档位别列进来——
      // 列进来就是每次白记一笔失败，还会把它自己的健康账拖黑。
      if (ch === 'kw' && want !== '128k') continue;
      all.push(ch);
      if (!lxCooling(platform, ch)) jobs.push(ch);   // 4.6.3：正在冷却的来源这一轮不问（按平台分开记）
    }
    if (!jobs.length) jobs = all;            // 全军冷却（或本来就只有一个）→ 照旧问，不能一条都没有
    if (!jobs.length) return null;
    // 4.7.0：账本里「从来没出过地址、还失败过 4 次」的通道这一轮就不问了——问它只是白等
    // 一条超时（最多 5.6 秒），而别的通道早就把地址给出去了。留一条兜底，不会一条都不问。
    if (jobs.length > 1) {
      var keptJobs = [];
      for (var kj = 0; kj < jobs.length; kj++) {
        if (lxHopeless(platform, jobs[kj])) continue;
        keptJobs.push(jobs[kj]);
      }
      if (keptJobs.length) jobs = keptJobs;
    }
    // 4.6.8：连着切歌时每家只问排在最前的那 2 条通道（altOrder 已按实测出地址的先后来排）
    if (altFast && !quick && jobs.length > 2) jobs = jobs.slice(0, 2);
    // 4.7.4：按剩余额度收紧这一轮问几家。额度还宽就问满，紧了只问最靠前的几家——
    // 少了这几家也不会没有地址，真正出地址的往往就是排在前面的那两条。
    var reqCap = relayJobCap(relayLeftReq(), jobs.length);
    if (!reqCap) { relaySkipN++; return null; }   // 4.8.4：额度见底，这一条候选干脆不问（日志要报出来）
    if (jobs.length > reqCap) jobs = jobs.slice(0, reqCap);
    var durSec = Math.max(30, Math.round(Number((cand && cand.ms) || 0) / 1000) || 240);
    var best = null, pending = 0, done = false, phase2 = false, phase3 = false;
    var tick = null;
    // 4.9.0：这一轮里「重量级」那条腿还回不回来（只有它给得出 24bit）
    var heavyCh = (platform === 'netease' || platform === 'kg') ? 'yuzhou' : '';
    var heavyOut = !heavyCh || jobs.indexOf(heavyCh) < 0;
    var lightAt = 0;
    var heavyPending = function () { return !heavyOut; };

    return await new Promise(function (resolve) {
      var cleanup = function () {
        try { if (tick) clearInterval(tick); } catch (e2) { }
        try { if (waveTimer) clearInterval(waveTimer); } catch (e3) { }
      };
      var waveTimer = null;
      var finish = function () { if (done) return; done = true; cleanup(); resolve(best); };
      // 5.4.1：不再「等不及就先给低档」。用户口径是直接给期望音质——所以要的档位这一轮
      // 真的没给出来（腿都回来了、手里还是空的）之后，才按 320k → 128k 顺序再问一遍。
      // 以前是 700ms 一到就并行开 320k、再 700ms 开 128k，谁先回谁定案，于是「无损档听着
      // 像 320k」「320k 档听着像 128k」——快的代价是档位名不副实，这条策略整个删掉。
      var fallbackRound = function () {
        if (done) return;
        if (!wantHi || firstType === '320k') return finish();
        if (best) return finish();              // 手里已经有能播的了（等它等来的，不是抢跑来的）
        if (!phase2) {
          phase2 = true;
          var leg2 = jobs.slice(0, relayLeftReq() >= 16 ? 2 : 1);
          if (!leg2.length) return finish();
          leg2.forEach(function (ch) { if (!done) fire(ch, '320k'); });
          return;
        }
        if (!phase3) {
          phase3 = true;
          // 3.8.5：第三腿 128k。港区冷门曲这几家经常只在中低档给地址
          //（真机：咪咕《皇后大道东》暗夜 · flac 三家全拒，320k 也空手），
          // 128k 几乎是它们最后还肯给的档位——听感差一点总比「无法播放」强。
          if (relayLeftReq() >= RELAY_REQ_LEG_MIN) {
            jobs.slice(0, 1).forEach(function (ch) { if (!done) fire(ch, '128k'); });
            return;
          }
        }
        finish();
      };
      // 5.4.1：期望档 = 128k 要 standard、320k 要 exhigh、无损/母带要 lossless 一档
      var targetRank = want === '128k' ? 1 : (want === '320k' ? 2 : 3);
      var take = function (hit) {
        if (!hit || !hit.url) return;
        if (!best || altRank(hit.tier) > altRank(best.tier) ||
          (altRank(hit.tier) === altRank(best.tier) && (hit.kbps || 0) > (best.kbps || 0))) {
          best = hit;
          altLastBy = hit.ch;
        }
        if (!best) return;
        if (altHi(best.tier)) {
          // 4.9.0：同是「无损」，手里这条还不够重、而那家重的还在路上 —— 给它 220ms
          var thin = want === 'flac24bit' && (best.kbps || 0) > 0 && (best.kbps || 0) < LX_HEAVY_KBPS;
          if (thin && heavyPending()) { if (!lightAt) lightAt = Date.now(); return; }
          finish();
          return;
        }
        // 5.4.1：低档一拿到期望档（或更高档）就收，不再陪同一波里三条慢腿等完——
        // 以前这里不收，等于把 1.2 秒就能给的地址拖到 5 秒。
        if (altRank(best.tier) >= targetRank) finish();
      };
      var fire = function (ch, type) {
        if (stopNow() || !relayLegAllow()) { relaySkipN++; return; }
        // 4.9.7：一条 lxAsk 腿内部还要展开脚本请求 + 探活（约 3-4 个真实请求）。
        // 兜底档（320k/128k）在剩余额度不够一条腿成本时就别开，避免总请求数突破预算；
        // 首轮取流腿（flac/flac24bit）始终放行，保证拿得到歌。
        if ((type === '320k' || type === '128k') && relayLeftReq() < 4) { relaySkipN++; return; }
        pending++;
        relayReqN++;
        var tFire = Date.now();     // 4.6.9：这家从发问到给地址用了多久，记进排序账本
        var left = Math.max(900, Math.min(LX_TIMEOUT_MS, deadline - Date.now()));
        try {
          altChannels[ch](cand, type, left, durSec).then(function (hit) {
            pending--;
            // 24-bit 那条腿出来的流按用户选的档回标（Hi-Res / 母带），
            // 否则宿主会把 ✓ 打在「无损」那行上，母带永远选不中。
            // 4.9.6：只认真高码率（>= LX_HEAVY_KBPS，对应 24bit）才回标母带；
            // 只有 16bit 无损（低码率）时如实保留 lossless，避免把 16bit 虚标成 24bit 母带。
            if (hit && type === 'flac24bit' && hit.tier === 'lossless' &&
                (hit.kbps || 0) >= LX_HEAVY_KBPS) hit.tier = wantTier || 'jymaster';
            if (ch === heavyCh) heavyOut = true;          // 4.9.0：重的那家已经回话了
            if (hit && hit.url) {
              lxHealthMark(platform, ch, '', true);      // 4.6.3：能出地址就是活的
              lxPerfMark(platform, ch, true, Date.now() - tFire);
            } else {
              lxPerfMark(platform, ch, false, 0);   // 连上了但没给地址，算半笔失败
            }
            take(hit);
            if (!done && pending <= 0) onIdle();
          }, function (errA) {
            pending--;
            altWhy[ALT_LABEL[ch] || ch] = altFailReason(errA);
            lxHealthMark(platform, ch, (errA && errA.message) || '', false);   // 4.6.3：网络层的失败才记账
            lxPerfMark(platform, ch, false, 0);
            if (!done && pending <= 0) onIdle();
          });
        } catch (eF) {
          pending--;
          if (!done && pending <= 0) onIdle();
        }
      };

      var firstType = want === 'flac24bit' ? 'flac24bit'
        : want === '128k' ? '128k'
        : want === '320k' ? '320k' : 'flac';
      // 5.4.1：分波问，不再一次性把同一平台所有腿全放出去。以前 128k 档一首歌要同时问
      // 6 家，每家脚本内部还要 3~4 个请求，光这一首就冲到 64 个上限、最后还得等最慢那家
      //（真机实测 5.6 秒）。现在一轮 2 家（按实测出地址的先后来排），这一波没给到期望档
      // 再放下一波，请求省一多半。
      var waveIdx = 0;
      // 5.4.1：期望档是无损/母带时，这几条腿就是「钱腿」——一次性全放出去并行问，
      // 分波只会把 1.7 秒拖成 6 秒；低档（320k/128k）腿便宜才分波，省请求。
      var waveSz = (firstType === 'flac' || firstType === 'flac24bit') ? jobs.length : 2;
      var fireWave = function (type) {
        var n = 0;
        while (waveIdx < jobs.length && n < waveSz) { fire(jobs[waveIdx++], type); n++; }
        return n;
      };
      var onIdle = function () {
        if (done) return;
        // 期望档还没到手、这一家还有腿没问过 → 接着问下一波（手里那条低档先留着当退档候选）。
        // 以前这里只看「有没有拿到东西」，某家回一条 320k 就当场收工，等于还是先给低音质。
        if (waveIdx < jobs.length && (!best || altRank(best.tier) < targetRank)) { fireWave(firstType); return; }
        fallbackRound();
      };
      // 5.4.2：脖子卡在「第一波那家偏偏是慢的」上。以前后面的腿要等这一波全部回话才发，
      // 真机上就是「三条快腿明明 0.4 秒就能给地址，却要等慢的那家 5 秒」。
      // 现在每 260ms 补一发下一波（期望档到手就停），既不空等，请求也不会一次性全放。
      waveTimer = setInterval(function () {
        if (done) return;
        if (!waveIdx || waveIdx >= jobs.length) return;
        if (best && altRank(best.tier) >= targetRank) return;
        fireWave(firstType);
      }, 260);
      if (jobs.length) fireWave(firstType);
      // 5.4.1：这一轮只问期望档。以前这里挂了两个 700ms 的定时器（先 320k 再 128k），
      // 本质就是「取流慢就先给低音质」，档位名不副实；退档改到「期望档确实没给出来」
      // 之后再走（见 fallbackRound），不再跟时间赛跑。
      tick = setInterval(function () {
        if (done) return;
        if (lightAt && (Date.now() - lightAt >= LX_HEAVY_WAIT_MS || !heavyPending())) { finish(); return; }
        if (Date.now() > deadline + 200) finish();
      }, 100);
      if (!jobs.length) finish();
      else if (!pending) onIdle();      // 一家都没问出去（额度/开关）时别就干等到超时
    });
  }

  // MARK: - 内置映匣解析（2.5.0 接入 / 2.9.9 变兜底 / 3.2.0 起与内置源并列抢答）
  // 宿主没有「插件调插件」的接口——sources 只能声明 requires，没有 match/invoke，
  // 所以要把映匣当音源用，只能把它的解析搬进来。
  // 3.2.0：它不再只是兜底——开关打开后，映匣和自家地址、七个内置源**同时**起跑，
  // 谁先给出好音质用谁（映匣实测能给 874kbps 的 FLAC）。全挂之后仍会收它那一枪的结果。
  // 3.2.1 起没有开关：每首歌都和自家地址、七个内置源一起抢。
  //   1) 匹配：按标题/艺人去 QQ/网易/酷我/咪咕各搜一次，认准同一条录音（映匣 2.4.0 的算法）。
  //      AM 自己那套按源搜在 QQ/酷我上常是 0 条，这一段补的就是这个洞。
  //   2) 通道：仍然用映匣那份远端脚本（yingxiaMusic.api），运行时加载、本地重放取流；
  //      上游加通道/换接口，这里跟着变，不用重新发版。脚本同步执行、靠抛出取数标记
  //      让我们去取，所以必须串行跑（globalThis.req 是全局的）。
  // 配置源固定，不设自定义入口：命令、菜单、提示里都不出现。
  var YX_CONF_URL = 'https://bright-harbor.pages.dev/v1/tvbox.json';
  var yxConfFailAt = 0, yxConfFailWhy = '';
  function yxConfUrls() { return [YX_CONF_URL]; }
  var YX_TTL = 6 * 60 * 60 * 1000;
  var YX_LABEL = { migu: '咪咕', nianxin: '念心', vkeys: 'VKeys', gdstudio: 'GD音乐台', xinghai: '星海', hyw: 'HYW' };
  var YX_VER_RE = /(live|remaster|remastered|deluxe|acoustic|instrumental|karaoke|demo|mono|stereo|remix|dj|伴奏|纯音乐|现场|重制|混音|翻唱|片尾|片头)/i;
  var yxScript = null;
  var yxScriptAt = 0;
  var yxChain = null;

  function yxB64(bytes) {
    var tab = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i];
      var b1 = i + 1 < bytes.length ? bytes[i + 1] : -1;
      var b2 = i + 2 < bytes.length ? bytes[i + 2] : -1;
      out += tab.charAt(b0 >> 2);
      out += tab.charAt(((b0 & 3) << 4) | (b1 >= 0 ? (b1 >> 4) : 0));
      out += b1 >= 0 ? tab.charAt(((b1 & 15) << 2) | (b2 >= 0 ? (b2 >> 6) : 0)) : '=';
      out += b2 >= 0 ? tab.charAt(b2 & 63) : '=';
    }
    return out;
  }

  /**
   * 远端脚本改写成「能中途续跑」的样子：把「这次要先取一次网络」的标记放出来，
   * 其它 catch 保持原样。两处都要全局替换——similar() 和 play() 各有一个同名 catch，
   * 只替换第一个的话 play() 仍会把标记吞成 invalidResponse（映匣 2.3.4 的坑）。
   */
  function yxCompile(code) {
    var stripOnly = function (c) { return c.replace(/export\s*\{[\s\S]*?\};?\s*$/, ''); };
    var injected = stripOnly(code)
      .replace(/return \{ error: "invalidResponse"/g,
        'if (error && error.__need) throw error; return { error: "invalidResponse"')
      .replace(/catch \{\s*return false;\s*\}/g,
        'catch (e) { if (e && e.__need) throw e; return false; }');
    var play = null;
    try { play = new Function(injected + '\nreturn play;')(); } catch (e1) { play = null; }
    if (typeof play !== 'function') {
      try { play = new Function(stripOnly(code) + '\nreturn play;')(); } catch (e2) { play = null; }
    }
    return typeof play === 'function' ? play : null;
  }

  /** 取映匣的源配置与远端脚本，6 小时一换 */
  async function yxLoad() {
    if (yxScript && Date.now() - yxScriptAt < YX_TTL) return yxScript;
    // 刚失败过就别说「再试一次」：真机上每首歌都去撞一遍被掐的域名，等于让每次兜底都多等 6 秒
    if (yxConfFailAt && Date.now() - yxConfFailAt < 10 * 60 * 1000) {
      throw new Error('配置 ' + String(yxConfFailWhy || '取不到').slice(0, 24) + '（10 分钟内不重试）');
    }
    var urls = yxConfUrls();
    var conf = null, lastWhy = '';
    for (var ui = 0; ui < urls.length; ui++) {
      try {
        conf = await relayFetch(urls[ui], { timeout: 4500, headers: { 'User-Agent': RELAY_UA_IOS } });
        var mTest = conf && conf.json && conf.json.yingxiaMusic;
        if (mTest && mTest.api) break;
        lastWhy = '格式不对';
        conf = null;
      } catch (eU) {
        lastWhy = String((eU && eU.message) || eU).slice(0, 30);
        conf = null;
      }
    }
    if (!conf) {
      yxConfFailAt = Date.now();
      yxConfFailWhy = lastWhy || '取不到';
      throw new Error('配置取不到（' + yxConfFailWhy + '）');
    }
    yxConfFailAt = 0; yxConfFailWhy = '';
    var music = conf.json && conf.json.yingxiaMusic;
    if (!music || !music.api) throw new Error('配置取不到');
    var js = await relayFetch(music.api, { timeout: 8000, headers: { 'User-Agent': RELAY_UA_WEB } });
    var play = js && js.text ? yxCompile(js.text) : null;
    if (!play) throw new Error('脚本解析失败');
    var order = [];
    var raw = music.order || [];
    for (var i = 0; i < raw.length; i++) {
      var p = raw[i];
      if (p && p[0] && p[1]) order.push([String(p[0]), String(p[1])]);
    }
    if (!order.length) throw new Error('配置没有通道顺序');
    yxScript = { play: play, order: order, api: music.api };
    yxScriptAt = Date.now();
    return yxScript;
  }

  /** 一次取数：脚本要的是 {code, content}；buffer=2 的（咪咕）要 base64 */
  function yxFetchRaw(url, options, left) {
    var o = options || {};
    var budget = Math.max(700, Math.min(6000, left || 4000));
    var init = { method: o.method || 'GET', headers: o.headers || {}, timeout: budget };
    if (o.body) init.body = o.body;
    return new Promise(function (resolve) {
      var done = false;
      var finish = function (v) { if (done) return; done = true; resolve(v); };
      try {
        setTimeout(function () { finish({ code: 0, content: '' }); }, budget + 120);
      } catch (eT) { }
      coda.net.fetch(url, init).then(function (resp) {
        var st = (resp && resp.status) || 0;
        if (!st) return finish({ code: 0, content: '' });
        if (o.buffer === 2) {
          if (typeof resp.arrayBuffer === 'function') {
            return resp.arrayBuffer().then(function (buf) {
              finish({ code: st, content: yxB64(new Uint8Array(buf)) });
            }, function () { finish({ code: 0, content: '' }); });
          }
          return finish({ code: 0, content: '' });
        }
        return resp.text().then(function (t) { finish({ code: st, content: String(t || '') }); },
          function () { finish({ code: 0, content: '' }); });
      }, function () { finish({ code: 0, content: '' }); });
    });
  }

  /** 跑一次远端 play()：轮到取数就抛标记，我们取完再从头续跑；串行，避免两条歌互相串数据 */
  function yxPlay(scr, flag, id, deadline) {
    var run = function () {
      return new Promise(function (resolve) {
        var memo = {};
        var prev = globalThis.req;
        var restore = function () { try { globalThis.req = prev; } catch (eR) { } };
        globalThis.req = function (url, options) {
          var key = String(url) + '\n' + JSON.stringify(options || {});
          if (Object.prototype.hasOwnProperty.call(memo, key)) return memo[key];
          var need = new Error('need-fetch');
          need.__need = { url: String(url), options: options || {}, key: key };
          throw need;
        };
        var round = 0;
        var step = function () {
          if (Date.now() > deadline - 200) { restore(); return resolve(null); }
          var out = null;
          var err = null;
          try { out = scr.play(JSON.stringify(flag), String(id)); } catch (e) { err = e; }
          if (!err) { restore(); return resolve(out || null); }
          if (!err.__need) {
            restore();
            return resolve({ error: String(err.message || err).slice(0, 40) });
          }
          var need = err.__need;
          yxFetchRaw(need.url, need.options, deadline - Date.now()).then(function (reply) {
            memo[need.key] = reply;
            round++;
            if (round > 24) { restore(); return resolve(null); }
            step();
          });
        };
        step();
      });
    };
    var p = yxChain ? yxChain.then(run, run) : run();
    yxChain = p.then(function () { }, function () { });
    return p;
  }

  function yxNorm(s) {
    // 4.9.9：外区条目是繁体（關於鄭州的記憶），各源回来的候选是简体，不做繁→简归一
    // 会把同一首歌误判成标题不符，外区在这套认歌逻辑里彻底失效。统一先转简体再比对。
    var out = relayToSimplified(String(s || '')).toLowerCase();
    out = out.replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】|\{[^}]*\}/g, ' ');
    out = out.replace(/[\s\-_·・.,，。:：;；!！?？'"“”‘’~～`^&/\\|+=*%#@()\[\]{}<>]+/g, ' ');
    return out.replace(/\s+/g, ' ').trim();
  }
  function yxCompact(s) { return yxNorm(s).replace(/\s+/g, ''); }

  /** 不剥括号的原名：给「歌手对不上」的严格档用 */
  function yxRawTitle(s) {
    return relayToSimplified(String(s || '')).toLowerCase().replace(/[\s\-_·・.,，。:：;；!！?？'"“”‘’~～^&\/\\|+=*%#@]+/g, '');
  }

  function yxSameTitle(a, b) {
    var ca = yxCompact(a), cb = yxCompact(b);
    if (!ca || !cb) return 0;
    if (ca === cb) return 100;
    var short = ca.length <= cb.length ? ca : cb;
    var long = ca.length <= cb.length ? cb : ca;
    if (short.length >= 4 && long.indexOf(short) >= 0 && short.length / long.length >= 0.6) return 70;
    return 0;
  }

  function yxArtistHit(candArtists, wantArtists) {
    for (var i = 0; i < wantArtists.length; i++) {
      var cw = yxCompact(wantArtists[i]);
      if (!cw) continue;
      for (var j = 0; j < candArtists.length; j++) {
        var cc = yxCompact(candArtists[j]);
        if (!cc) continue;
        if (cc === cw) return 1;
        if (cw.length >= 2 && (cc.indexOf(cw) >= 0 || cw.indexOf(cc) >= 0)) return 0.8;
      }
    }
    return 0;
  }

  /** 一条候选值多少分：标题、版本标签、艺人、时长，四项对齐映匣 2.4.0 */
  function yxScore(cand, want) {
    var s = 0;
    var titleScore = yxSameTitle(want.title, cand.title);
    var alts = cand.altTitles || [];
    for (var i = 0; i < alts.length && !titleScore; i++) titleScore = yxSameTitle(want.title, alts[i]);
    if (!titleScore) return 0;
    s += titleScore;
    var verWant = YX_VER_RE.test(String(want.title || ''));
    var verCand = YX_VER_RE.test(String(cand.title || ''));
    if (verWant !== verCand) return 0;
    var a = yxArtistHit(cand.artists || [], want.artists || []);
    s += a * 30;
    if (!a) {
      // 2.5.1：歌手对不上时只认一字不差的原名。以前括号会被剥掉，「那天下雨了（林俊杰）」
      // 会被当成同一条录音，等于拿别人的歌顶上去。
      if (titleScore < 100) return 0;
      if (yxRawTitle(want.title) !== yxRawTitle(cand.title)) return 0;
    }
    if (want.ms && cand.ms) {
      var diff = Math.abs(want.ms - cand.ms);
      if (diff <= 5000) s += 15;
      else if (diff > 25000) return 0;
      else s += 4;
    }
    return s;
  }

  function yxMs(v) {
    var n = Number(v);
    if (!n || isNaN(n)) return 0;
    if (n < 6000) n = n * 1000;
    return Math.round(n);
  }

  async function yxSearchNetease(query, left) {
    var url = 'https://music.163.com/api/cloudsearch/pc?s=' + encodeURIComponent(query) +
      '&type=1&limit=20&offset=0&total=true';
    var r = await relayFetch(url, {
      timeout: Math.max(800, Math.min(3500, left)),
      headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://music.163.com/', 'Cookie': 'os=ios; appver=8.10.90' },
    });
    var rows = (r.json && r.json.result && r.json.result.songs) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.id) continue;
      var names = [];
      var ars = row.ar || row.artists || [];
      for (var j = 0; j < ars.length; j++) if (ars[j] && ars[j].name) names.push(String(ars[j].name));
      var alts = [];
      var aa = [].concat(row.alia || [], row.tns || []);
      for (var k = 0; k < aa.length; k++) if (aa[k]) alts.push(String(aa[k]));
      out.push({ platform: 'netease', id: String(row.id), title: String(row.name || ''), artists: names, altTitles: alts, ms: yxMs(row.dt || row.duration) });
    }
    return out;
  }

  async function yxSearchMigu(query, left) {
    var url = 'https://app.u.nf.migu.cn/pc/resource/song/item/search/v1.0?text=' + encodeURIComponent(query);
    var r = await relayFetch(url, {
      timeout: Math.max(800, Math.min(2200, left)),
      headers: { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://music.migu.cn/' },
    });
    var j = r.json || {};
    var rows = Array.isArray(j) ? j : ((j.data && j.data.list) || []);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.contentId) continue;
      var names = [];
      var sl = row.singerList || [];
      for (var j2 = 0; j2 < sl.length; j2++) if (sl[j2] && sl[j2].name) names.push(String(sl[j2].name));
      var id = String(row.contentId);
      // 咪咕通道认「歌曲id_版权id」的组合，列表里两个都在
      if (row.copyrightId) id = id + '_' + String(row.copyrightId);
      out.push({ platform: 'migu', id: id, title: String(row.songName || ''), artists: names, altTitles: [], ms: yxMs(row.duration) });
    }
    return out;
  }

  async function yxSearchKuwo(query, left) {
    if (!j && text) { try { j = JSON.parse(text.replace(/'/g, '"')); } catch (eK) { j = null; } }
    var rows = (j && (j.abslist || j.list)) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row) continue;
      var raw = String(row.MUSICRID || row.musicrid || row.rid || '');
      var id = raw.replace(/^MUSIC_/, '');
      if (!id) continue;
      var names = [];
      var ar = String(row.ARTIST || row.artist || '');
      if (ar) {
        var bits = ar.split(/[&、\/]/);
        for (var j2 = 0; j2 < bits.length; j2++) if (bits[j2].trim()) names.push(bits[j2].trim());
      }
      var title = String(row.SONGNAME || row.NAME || row.songname || '');
      if (!title) continue;
      out.push({ platform: 'kuwo', id: id, title: title, artists: names, altTitles: [], ms: yxMs(row.DURATION || row.duration) });
    }
    return out;
  }

  async function yxSearchQQ(query, left) {
    var url = 'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=20&format=json&t=0&w=' + encodeURIComponent(query);
    var r = await relayFetch(url, {
      timeout: Math.max(800, Math.min(3500, left)),
      headers: { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://y.qq.com/' },
    });
    var j = r.json || {};
    var rows = (((j.data || {}).song || {}).list) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row) continue;
      var mid = row.songmid || row.mid || '';
      if (!mid) continue;
      var names = [];
      var sg = row.singer || [];
      for (var j2 = 0; j2 < sg.length; j2++) if (sg[j2] && sg[j2].name) names.push(String(sg[j2].name));
      var title = String(row.songname || '').replace(/<[^>]+>/g, '');
      if (!title) continue;
      out.push({ platform: 'qq', id: String(mid), title: title, artists: names, altTitles: [], ms: yxMs(Math.round((Number(row.interval) || 0) * 1000)) });
    }
    return out;
  }

  function yxRank(parts, want) {
    var scored = [];
    for (var i = 0; i < parts.length; i++) {
      var rows = parts[i] || [];
      for (var j = 0; j < rows.length; j++) {
        var sc = yxScore(rows[j], want);
        if (sc > 0) scored.push({ cand: rows[j], score: sc });
      }
    }
    scored.sort(function (a, b) { return b.score - a.score; });
    var seen = {};
    var out = [];
    for (var k = 0; k < scored.length; k++) {
      var key = scored[k].cand.platform + ':' + scored[k].cand.id;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(scored[k].cand);
      if (out.length >= 3) break;
    }
    return out;
  }

  /**
   * 映匣「认录音」：按「标题＋首位艺人」四个平台各搜一轮，必要时只按标题补一轮，
   * 返回按同一条录音打分排好序的候选（最多 3 条）。
   * 2.5.1：搜索与取流拆成两段，好让搜索跟自家搜索同时起跑。
   */
  async function yxFind(want, deadline) {
    if (!want || !want.title) return [];
    var queries = [want.title + (want.artists[0] ? (' ' + want.artists[0]) : '')];
    if (want.artists.length) queries.push(want.title);
    var cands = [];
    for (var i = 0; i < queries.length; i++) {
      if (deadline - Date.now() < 900) break;
      var left = deadline - Date.now();
      var parts = await Promise.all([
        yxSearchNetease(queries[i], left).catch(function () { return []; }),
        yxSearchMigu(queries[i], left).catch(function () { return []; }),
        yxSearchKuwo(queries[i], left).catch(function () { return []; }),
        yxSearchQQ(queries[i], left).catch(function () { return []; }),
      ]);
      cands = yxRank(parts, want);
      if (cands.length) break;
    }
    return cands;
  }

  /**
   * 映匣「取流」：拿认出来的候选按通道顺序要地址。
   * 命中回 {url, channel, platform, cand, quality, format, bitrate}，没拿到回 null（原因写进 note.why）。
   */
  async function yxTake(cands, want, deadline, quality, note) {
    if (!cands || !cands.length) return null;
    var scr = null;
    try { scr = await yxLoad(); } catch (eL) {
      if (note) note.why = '通道脚本 ' + String((eL && eL.message) || eL).slice(0, 30);
      return null;
    }
    var q = quality === 'standard' ? 'standard'
      : (quality === 'higher' || quality === 'exhigh') ? 'high' : 'lossless';
    var hywKey = '';
    try { hywKey = String(coda.storage.get('am-hyw-key', '') || ''); } catch (eH) { }
    var why = [];
    for (var c = 0; c < cands.length; c++) {
      var cand = cands[c];
      for (var o = 0; o < scr.order.length; o++) {
        var pair = scr.order[o];
        if (!pair || pair[0] !== cand.platform) continue;
        var ch = pair[1];
        if (!ch) continue;
        if (ch === 'hyw' && !hywKey) continue;
        if (deadline - Date.now() < 500) { why.push('预算用完'); o = scr.order.length; c = cands.length; break; }
        var key = ch === 'hyw' ? hywKey : '';
        var res = null;
        try {
          res = await yxPlay(scr, { channel: ch, platform: cand.platform, quality: q, key: key }, cand.id, deadline);
        } catch (eP) { res = null; }
        if (res && res.url) {
          var isFlac = /\.flac(\?|$)/i.test(String(res.url));
          return {
            url: String(res.url),
            channel: ch,
            platform: cand.platform,
            cand: cand,
            quality: isFlac ? 'lossless' : 'exhigh',
            format: isFlac ? 'flac' : 'mp3',
            bitrate: isFlac ? 900000 : 320000,
            // 4.9.9：与网易云直连同理，艺人不匹配即替代录音，交给 yxWrap 标「替代版」。
            lenient: !yxArtistHit(cand.artists || [], want.artists || []),
          };
        }
        why.push((YX_LABEL[ch] || ch) + ' ' + ((res && res.error) || 'noResource'));
      }
    }
    if (note) note.why = why.slice(0, 3).join(' / ');
    return null;
  }

  /** 独立入口（自测/串行调用用）：认录音 + 取流一把做完 */
  async function yxResolve(want, deadline, quality) {
    var note = {};
    var cands = await yxFind(want, deadline);
    if (!cands.length) {
      coda.log.info('取流: 《' + want.title + '》四个平台都没有同一条录音');
      return null;
    }
    var hit = await yxTake(cands, want, deadline, quality, note);
    // 5.4.0：替代录音护栏——映匣认出来的「艺人对不上」的同名录音也不当本尊放，
    // 道理和网易云直连那条腿一样（低档宁可慢一点也别放伴奏）。开「开模糊」才放行。
    if (hit && hit.lenient && !relayFuzzyOn()) {
      coda.log.info('取流: 《' + want.title + '》只有替代录音（艺人不是本尊），已跳过');
      return null;
    }
    if (!hit) coda.log.info('取流: 《' + want.title + '》认出 ' + cands.length + ' 条，通道没给地址（' + (note.why || '超时') + '）');
    return hit;
  }

  /** 把映匣的命中包成和第三方通道一样的形状，好让两者直接抢答 */
  function yxWrap(h) {
    return {
      cand: {
        provider: h.platform, id: h.cand.id, title: h.cand.title,
        artists: h.cand.artists || [], ms: h.cand.ms || 0,
        lenient: !!h.lenient, coverOnly: false,
      },
      stream: { url: h.url, quality: h.quality, format: h.format, bitrate: h.bitrate },
      viaAlt: '映匣·' + (YX_LABEL[h.channel] || h.channel),
      yx: true,
      yxLabel: (YX_LABEL[h.channel] || h.channel),
    };
  }

  // ---- 网易云直连（3.7.0 第八个内置源）------------------------------------
  // 实测（2026-12）：music.163.com 的 cloudsearch/pc 认歌 + enhance/player/url?br=320000
  // 直接回 320k mp3 直链（m10/m701/m801.music.126.net），宿主播放器 UA 裸探 206、
  // 不用 Referer、不用 Cookie、不用中转、不用登录。版权受限的曲目不带 url 或带
  // freeTrialInfo（30 秒试听），这两种一律判成「没源」，交给别的源，绝不当原版放。
  var WY_HEADERS = { 'User-Agent': RELAY_UA_WEB, 'Referer': 'https://music.163.com/' };

  async function wyUrlOf(id, br, deadline) {
    var left = Math.max(700, Math.min(2600, deadline - Date.now()));
    var r = await relayFetch('https://music.163.com/api/song/enhance/player/url?ids=[' +
      encodeURIComponent(String(id)) + ']&br=' + br, { timeout: left, headers: WY_HEADERS });
    var rows = (r.json && r.json.data) || [];
    var d = rows[0] || {};
    if (!d.url) return null;
    if (d.freeTrialInfo) return null;
    var gotBr = Number(d.br || 0) || br;
    if (gotBr < 96000) return null;
    var size = Number(d.size || 0), ms = Number(d.time || d.duration || 0);
    if (size && ms && gotBr && ms > 30000) {
      var full = ms / 1000 * gotBr / 8;
      if (full && size < full * 0.7) return null;   // 体积只有三成，是试听段
    }
    return { url: String(d.url), br: gotBr, size: size };
  }

  /** 认歌 + 取流一把做完；拿不到回 null（不抛） */
  async function wyResolve(want, deadline, quality, known) {
    if (!want || !want.title) return null;
    var wq = qualityWant(quality);
    var br = wq === '128k' ? 128000 : 320000;
    var arts = want.artists || [];
    var queries = [want.title + (arts[0] ? (' ' + arts[0]) : '')];
    if (arts.length) queries.push(want.title);
    // 4.9.4：接力那一轮已经把网易搜过了（relayRanked 的候选池就含网易），这里又照同一组
    // 查询再搜一遍，等于同一首歌白打两三个搜索请求、还要多等一次往返。候选认出来了就先
    // 拿它的 id 直接问地址；只有它给不出、时间又还够，才退回自己搜。
    var picks = (known && known.length) ? known.slice(0, 2) : [];
    var selfSearched = false;
    var searchOwn = async function () {
      if (selfSearched) return picks;
      selfSearched = true;
      for (var i = 0; i < queries.length; i++) {
        if (deadline - Date.now() < 700) break;
        var rows = [];
        try { rows = await yxSearchNetease(queries[i], Math.min(1800, Math.max(700, deadline - Date.now()))); }
        catch (eS) { rows = []; }
        var got2 = yxRank([rows], want);
        if (got2.length) { picks = got2; break; }
      }
      return picks;
    };
    var ask = async function () {
      for (var p = 0; p < picks.length && p < 2; p++) {
        if (deadline - Date.now() < 600) break;
        // 5.4.0：艺人不是本尊的同名录音（网易叫「替代录音」，实际多半是翻唱/伴奏/
        // 器乐版）不再当本尊放。以前它 0.6 秒就回、抢在正版 LX 通道（1.1~1.8 秒）
        // 前面定案，128k/320k 档听「发如雪」就是在放伴奏。宁可这条腿空着让别人接着问，
        // 也别让人听到一首不对味的录音：只有用户自己开了「开模糊」才放行。
        var lenP = !yxArtistHit(picks[p].artists || [], want.artists || []);
        if (lenP && !relayFuzzyOn()) continue;
        var got = null;
        try { got = await wyUrlOf(picks[p].id, br, deadline); } catch (eU) { got = null; }
        if (got) {
          return {
            url: got.url, cand: picks[p], channel: 'wy',
            quality: got.br >= 300000 ? 'exhigh' : 'standard',
            format: 'mp3', bitrate: got.br,
            // 4.9.9：艺人对不上（标题一字不差、时长接近才会走到这），是替代录音，
            // 标 lenient 让播放条显示「替代版」，不把别人的歌当本尊静默播放。
            lenient: lenP,
          };
        }
      }
      return null;
    };
    if (!picks.length) await searchOwn();
    if (!picks.length) return null;
    var hit = await ask();
    if (hit) return hit;
    // 拿候选池里的 id 问不出地址（锁区/风控/那条是试听）时，再自己搜一次——
    // 只是把「本来第一件事就做的重复搜索」挪到失败之后，成功路径上省掉一整轮。
    if (known && known.length) {
      picks = [];
      await searchOwn();
      if (picks.length) return await ask();
    }
    return null;
  }

  /** 包成和别家通道一样的形状，好直接进抢答队列 */
  function wyWrap(h) {
    return {
      cand: {
        provider: 'netease', id: h.cand.id, title: h.cand.title,
        artists: h.cand.artists || [], ms: h.cand.ms || 0,
        lenient: !!h.lenient, coverOnly: false,
      },
      stream: { url: h.url, quality: h.quality, format: h.format, bitrate: h.bitrate },
      viaAlt: '直连',
      wy: true,
    };
  }

  // ---- 映匣兜底开关（2.9.9）---------------------------------------------
  // 默认关：不写「开兜底」就完全不碰远端配置，行为和 2.9.8 一模一样。
  var RELAY_YX_BUDGET_MS = 2600;   // 兜底自己的预算，不占内置源那 4 秒

  /** 3.1.4：兜底在任何档位都召。
   *  以前只在 128k/320k 档召，理由是「映匣最高只到 320k」——真机实测这条假设是错的：
   *  映匣通道能直接给 874 kbps 的 FLAC（宿主「音源优选」里就写着 映匣 · 母带 · 874 kbps），
   *  所以无损/母带/Hi-Res 档没地址时也该问它一次，只是 FLAC 通道慢一点，预算放宽 900ms。 */
  function yxFallbackBudgetMs(quality) {
    var wq = qualityWant(quality);
    if (wq === '128k' || wq === '320k') return RELAY_YX_BUDGET_MS;
    return RELAY_YX_BUDGET_MS + 900;
  }
  /** 自家地址与内置源并行时的音质排名：无损/母带 > 320k > 128k */
  function streamRank(stream) {
    var q = String((stream && stream.quality) || '');
    var br = Number((stream && stream.bitrate) || 0);
    if (/jymaster|hires|lossless/i.test(q) || br >= 600000) return 3;
    if (/exhigh|higher/i.test(q) || br >= 200000) return 2;
    return 1;
  }

  /**
   * 4.8.1：抢地址这一枪提前收了之后，还没回来的高音质腿不浪费——
   * 谁最后给了无损/母带，就把它塞进这首的 24bit 缓存，切档或重播立刻拿到。
   */
  function relayParkHi(pros, id, title) {
    if (!id || !pros || !pros.length) return;
    pros.forEach(function (p) {
      try {
        Promise.resolve(p).then(function (h) {
          try {
            if (!h || !h.stream) return;
            if (streamRank(h.stream) < 3) return;
            if (relayHiCache[id]) return;
            relayHiCache[id] = {
              at: Date.now(),
              urlAt: Date.now(),
              value: {
                ch: h.stream.ch || '',
                url: h.stream.url,
                quality: h.stream.quality || 'jymaster',
                format: h.stream.format || '',
                bitrate: h.stream.bitrate || 0,
                durationMs: h.stream.durationMs || 0,
                title: h.stream.title || ''
              }
            };
            lgWarn('relay: 《' + title + '》先交了能播的，母带晚到一步，已存进缓存（切档即用）');
            relayDiskTouch();     // 4.9.2：这条也落盘，宿主重启后还能接着用
          } catch (ePk) { }
        }).catch(function () { });
      } catch (eP2) { }
    });
  }

  /**
   * 3.2.0：多个源一起抢地址，按音质定案（无损 > 320k > 128k）。
   * 以前只有「自家地址 vs 内置源」两家在抢，映匣只能等它们全挂才上场；
   * 现在映匣也是选手之一，谁先给出高音质用谁。
   */
  function hiAliveNow(done, hiIdx) {
    return (hiIdx == null || hiIdx < 0) ? true : !done[hiIdx];
  }

  async function raceSources(pros, graceMs, quick, hiUntil, hiIdx, wantRank) {
    var list = [], done = [], ps = [], i;
    for (i = 0; i < pros.length; i++) {
      list.push(null); done.push(false);
      (function (idx) {
        ps.push(Promise.resolve(pros[idx]).then(function (v) { list[idx] = v || null; done[idx] = true; },
          function () { done[idx] = true; }));
      })(i);
    }
    var t0 = Date.now();
    while (true) {
      var best = 0, any = false, allDone = true;
      for (i = 0; i < list.length; i++) {
        if (list[i]) { any = true; var r0 = streamRank(list[i].stream); if (r0 > best) best = r0; }
        if (!done[i]) allDone = false;
      }
      // 5.4.2：拿到期望档就定案。以前这里只认「无损到手」（best>=3），于是 320k/128k 档
      // 明明第 357ms 就拿到对档的地址，还非要陪跑到 grace 的 1100ms——真机上就是
      // 「明明能快 0.7 秒，却每次都等到 1.5 秒」。无损/母带档行为不变（wantRank=3）。
      if (best >= (wantRank || 3)) break;
      if (allDone) break;
      // 4.8.1：给别人平台的曲目当音源时，宿主那一轮只肯等到 1 秒上下——先有能播的就交，
      // 别为了等母带把整首拖到窗口外面（真机：老街 2.2 秒才定案，宿主 1.0~1.2 秒就记了失败）。
      if (any && Date.now() - t0 >= (quick ? 150 : graceMs)) {
        // 5.4.1：自家曲目不再「谁先回来就用谁」。用户要的是期望音质——能出无损的那条腿
        //（lxP）还在跑、手里又只有 320k 时，等它把话说清楚（给不出再退档），
        // 而不是到点就把低一档交上去。上限由 hiUntil 兜着，不会无限等。
        var hiAlive = (hiIdx == null || hiIdx < 0) ? true : !done[hiIdx];
        if (best > 0 && best < 3 && hiAlive && hiUntil && Date.now() < hiUntil) { await relaySleep(60); continue; }
        if (quick && hiUntil && best < 3 && hiAlive && Date.now() < hiUntil) { await relaySleep(60); continue; }
        break;
      }
      // 4.9.3：连「一条能播的都还没有」时，也别在母带腿还在跑的时候提前收卷
      if (Date.now() - t0 >= graceMs + 3400 && !(quick && hiUntil && hiAliveNow(done, hiIdx) && Date.now() < hiUntil)) break;
      await relaySleep(60);
    }
    // 5.4.2：手里已经是最高的那一档（无损/母带 = 3）时，别再陪其它腿多等 400ms——
    // 再等也不可能等到比 3 更好的东西，纯属把 0.4 秒白送出去（真机实测：腿 382ms 给地址，
    // 定案却拖到 827ms，多出来的 445ms 全耗在这句 race 上）。
    var topRank = 0;
    for (i = 0; i < list.length; i++) {
      if (!list[i]) continue;
      var tr0 = streamRank(list[i].stream);
      if (tr0 > topRank) topRank = tr0;
    }
    if (topRank < (wantRank || 3)) {
      try { await Promise.race([Promise.all(ps), relaySleep(quick ? 80 : 400)]); } catch (e) { }
    }
    var pick = null, pickRank = -1;
    for (i = 0; i < list.length; i++) {
      if (!list[i]) continue;
      var r = streamRank(list[i].stream);
      if (r > pickRank) { pickRank = r; pick = list[i]; }
    }
    return pick;
  }

  /** 按候选顺序换地址：先要无损，拿不到才认 320k；最多试 4 条候选 */
  /** 宿主的音质档 → 内置通道要问的档：标准/较高/极高→320k，无损→flac，24bit/母带→flac24bit */
  var QUALITY_WANT_MEMO = {};
  function qualityWant(quality) {
    var raw = String(quality || '');
    var memo = QUALITY_WANT_MEMO[raw];
    if (memo) return memo;
    var q = raw.toLowerCase();
    var out = !q ? 'flac'
      : /standard|128/.test(q) ? '128k'
      : /24|hires|hi-res|master|jymaster|jyeffect/.test(q) ? 'flac24bit'
      : /lossless|flac/.test(q) ? 'flac'
      : '320k';
    if (Object.keys(QUALITY_WANT_MEMO).length > 48) QUALITY_WANT_MEMO = {};
    QUALITY_WANT_MEMO[raw] = out;
    return out;
  }

  var ALT_CAND_STAGGER_MS = 450;   // 候选之间不再排队等：前一条过了 450ms 还没给出可用档，后一条就起跑

  async function relayAltPass(cands, deadline, quality, quick) {
    if (!cands || !cands.length) return null;
    var stopRef = { stop: false };   // 4.8.4：有人给了地址就全体收工
    var want = qualityWant(quality);
    var wantHi = want !== '320k' && want !== '128k';
    // 24-bit 一律回标母带：菜单里只留了母带那一行，回标 hires 会让 ✓ 悬空
    var wantTier = 'jymaster';
    // 拿到不低于所选档的流就收，别为了找更好的再耗三条候选
    var wantRank = want === '128k' ? 1 : (want === '320k' ? 2 : 3);
    var list = cands.slice(0, quick ? 6 : 4);
    var fallback = null;
    // 2.9.8：以前是「候选一等到死才轮到候选二」——320k 档上真机实测要 4.5 秒（宇宙那条
    // 酷狗腿很慢，别家 0.4 秒就能给）。现在改成梯队：第一个立刻发，之后每 450ms 起一个，
    // 谁先给出不低于所选档的流就用谁；总请求数不变，只是把等待叠起来。
    return await new Promise(function (resolve) {
      var started = 0, pending = 0, finished = false, timer = null;
      var stop = function () { if (timer) { try { clearInterval(timer); } catch (e1) { } timer = null; } };
      var finish = function (v) {
        if (finished) return;
        finished = true;
        stopRef.stop = true;
        stop();
        resolve(v || fallback);
      };
      var hide = function (cand, s) {
        return {
          cand: cand,
          stream: { url: s.url, quality: s.tier, format: s.format, bitrate: s.bitrate },
          viaAlt: s.ch,
          kbps: s.kbps,
        };
      };
      var startOne = function () {
        var cand = list[started++];
        pending++;
        var p = null;
        try { p = altStream(cand, deadline, wantHi, want, wantTier, quick, stopRef); } catch (e0) { p = null; }
        if (!p || !p.then) { pending--; return; }
        p.then(function (s) {
          pending--;
          if (finished) return;
          if (s && s.url) {
            var pack = hide(cand, s);
            if (altRank(s.tier) >= wantRank) { finish(pack); return; }
            if (!fallback || altRank(s.tier) > altRank(fallback.stream.quality)) fallback = pack;
          }
          if (pending <= 0 && started >= list.length) finish(null);
        }, function () {
          pending--;
          if (!finished && pending <= 0 && started >= list.length) finish(null);
        });
      };
      if (quick) {
        // 4.8.2：给别人平台当音源时不等梯队，候选一上来就全发——真机上顺着 450ms 排队，
        // 排在第 4 位的通道还没轮到，宿主那一轮已经结束了。
        while (started < list.length) startOne();
      } else {
        startOne();
      }
      timer = setInterval(function () {
        if (finished) { stop(); return; }
        if (started >= list.length) { if (pending <= 0) finish(null); return; }
        if (deadline - Date.now() < 900) { if (pending <= 0) finish(null); return; }
        startOne();
      }, ALT_CAND_STAGGER_MS);
    });
  }

  /**
   * 1.3.9 提速：候选不再一个一个串着取流。
   * 排在前的先发、后面的每 350ms 顺延一个（梯队），谁先拿到地址就用谁；
   * 前一个挂了也不用等满 9 秒超时——这是「点一首歌要等十几秒」的主因。
   * 语义不变：原版候选全部试完才轮到翻唱，翻唱不会抢在原版前面出声。
   */
  /**
   * 3.1.2：广告 / 试听片段闸门。
   * 只认得「文件有多大」的通道（网易 size、酷狗 fileSize、酷我 content-length、咪咕探测）
   * 都能反推出真实时长；比曲目短掉 40% 以上就判成广告条或试听片段，当没拿到地址处理。
   * 大小不明一律放行——宁可放过，也不误杀。
   */
  function relayShortSecs(stream, trackMs) {
    var trackSec = (Number(trackMs) || 0) / 1000;
    if (!(trackSec >= 90)) return 0;
    var secs = Number(stream && stream.secs) || 0;
    if (!secs) {
      var bytes = Number(stream && (stream.expectBytes || stream.size || stream.bytes)) || 0;
      var br = Number(stream && stream.bitrate) || 0;
      if (bytes > 0 && br > 0) secs = bytes * 8 / br;
    }
    if (!(secs > 0)) return 0;
    return secs < trackSec * 0.6 ? Math.round(secs) : 0;
  }

  async function relayFirstStream(cands, deadline, trackMs) {
    if (!cands.length) return null;
    var winner = null;
    var remaining = cands.length;
    return await new Promise(function (resolve) {
      var done = false;
      var finish = function (v) { if (done) return; done = true; resolve(v || winner); };
      try {
        setTimeout(function () { finish(winner); }, Math.max(200, deadline - Date.now()));
      } catch (e) { }
      cands.forEach(function (cand, idx) {
        (async function () {
          if (idx) await relaySleep(Math.min(350 * idx, 1200));
          if (done) return null;
          var leftMs = deadline - Date.now();
          if (leftMs < 700) return null;
          var tmo = Math.max(800, Math.min(2600, leftMs));
          var stream = null;
          try {
            stream = cand.provider === 'netease' ? await neteaseStream(cand.id, tmo)
              : cand.provider === 'qq' ? await qqStream(cand, tmo)
              : cand.provider === 'kuwo' ? await kuwoStream(cand, tmo)
              : cand.provider === 'kg' ? await kgStream(cand, tmo)
              : cand.provider === 'migu' ? await miguStream(cand, tmo)
              : null;      // 4.6.3：汽水没有自家直连，交给内置源那四条链路
          } catch (e) { stream = null; }
          if (stream && stream.url) {
            // 3.1.2：文件明显不够整首长度 → 广告/试听片段，换下一条候选
            var shortSec = relayShortSecs(stream, trackMs);
            if (shortSec) {
              // 4.6.6：这类「只给片段」以前每条候选刷一行，改成记账、末尾一行汇总
              relayShortSkip++;
              return null;
            }
            if (!winner) winner = { cand: cand, stream: stream };
            return winner;
          }
          return null;
        })().then(function (r) {
          remaining--;
          if (r && r.stream) finish(r);
          else if (remaining <= 0) finish(winner);
        }, function () {
          remaining--;
          if (remaining <= 0) finish(winner);
        });
      });
    });
  }

  /** AM 曲目 → 其它平台的可播直链；找不到返回 null */
  /** 2.6.0 起播放端不再调用（见 playback.audio 里的说明）；代码保留，方便要回时再开 */
  /** 候选列表带缓存版：命中就跳过整轮平台搜索，顺手把上次的日志口径复原 */
  /** 4.6.7：从排好序的候选里挑「先问哪几条」。原版最多 4 条（每家最多占 2 个名额，
   *  铺不满再按分数补回来），同曲录音最多 3 条。 */
  function relayPickStreamCands(ranked) {
    var originals = [], covers = [], spill = [], byProv = {};
    for (var i = 0; i < (ranked || []).length; i++) {
      var c = ranked[i] && ranked[i].cand;
      if (!c) continue;
      if (c.coverOnly) {
        if (covers.length < 3) covers.push(c);
        continue;
      }
      if (originals.length >= 4) continue;
      var pv = String(c.provider || '');
      if (pv && (byProv[pv] || 0) >= 2) { spill.push(c); continue; }
      if (pv) byProv[pv] = (byProv[pv] || 0) + 1;
      originals.push(c);
    }
    for (var s = 0; s < spill.length && originals.length < 4; s++) originals.push(spill[s]);
    return { originals: originals, covers: covers };
  }

  /** 4.6.7：末位补一枪——所有平台都没给出地址时再问一次汽水，认出来就立刻去要地址。
   *  只在失败路径上跑，成功路径一个请求都不多发。 */
  async function relayQsRescue(item, want, ranked, deadline, quality) {
    try {
      for (var i = 0; i < (ranked || []).length; i++) {
        if (ranked[i] && ranked[i].cand && ranked[i].cand.provider === 'qs') return null;   // 汽水已经在池子里了
      }
      var left = deadline - Date.now();
      if (left < 900) return null;
      var queries = relayBaseQueries(want, item).queries;
      var rows = await relayQueryPool(queries, Math.min(1400, left - 400), ['qs'], want, 400);
      if (!rows || !rows.length) {
        try { coda.log.info('relay: 谁都没给地址，汽水也没有这条'); } catch (e1) { }
        return null;
      }
      var cands = [];
      var pool = relayRankPool(want, rows);
      for (var r = 0; r < pool.length && cands.length < 2; r++) cands.push(pool[r].cand);
      if (!cands.length) {
        try { coda.log.info('relay: 谁都没给地址，汽水搜到的也不是这条'); } catch (e2) { }
        return null;
      }
      try { coda.log.info('relay: 谁都没给地址，汽水认出 ' + cands.length + ' 条，再去要一次'); } catch (e3) { }
      return await relayAltPass(cands, Math.max(Date.now() + 1600, deadline + 1200), quality);
    } catch (e0) { return null; }
  }

  async function relayRankedCached(item, quick) {
    var id = relayItemKey(item);   // 4.6.7：带曲目指纹，别让别的平台的同 id 曲目吃到别人的候选
    var hit = id ? relayRankCache[id] : null;
    if (hit && Date.now() - hit.at < RELAY_RANK_MS) {
      relayLastCover = hit.cover || '';
      relayLastVariants = hit.variants || '';
      relayLastTitleWhy = hit.titleWhy || '';
      relayLastClose = hit.close || '';
      return hit.rows;
    }
    var rows = await relayRanked(item, 0, 0, null, false, quick);
    if (id && rows && rows.length) {
      if (Object.keys(relayRankCache).length > 200) relayLruTrim(relayRankCache, 150);
      relayRankCache[id] = {
        at: Date.now(), rows: rows,
        cover: relayLastCover, variants: relayLastVariants,
        titleWhy: relayLastTitleWhy, close: relayLastClose,
      };
    }
    return rows;
  }

  /** 3.4.4：判死的状态写成一句人话 */
  function relayDeadNote() {
    return relayDeadStatus ? ('HTTP ' + relayDeadStatus) : '连不上';
  }

  /** 4.6.6：把「还有效、且真有地址」的那部分写进 storage（攒 1.5 秒再写，别一首歌写十次） */
  function relayDiskSave() {
    if (!relayDiskDirty) return;
    relayDiskDirty = false;
    try {
      var now = Date.now();
      var keys = [];
      for (var k in relayCache) {
        if (!Object.prototype.hasOwnProperty.call(relayCache, k)) continue;
        var e = relayCache[k];
        if (!e || !e.value || !e.value.url) continue;          // 没搜到 / 没地址的结论不落盘
        if (now - (e.at || 0) >= RELAY_OK_MS) continue;         // 过期的也不落
        keys.push(k);
      }
      keys.sort(function (a, b) { return (relayCache[b].at || 0) - (relayCache[a].at || 0); });
      var out = {};
      for (var i = 0; i < keys.length && i < RELAY_DISK_CAP; i++) out[keys[i]] = relayCache[keys[i]];
      // 4.9.2：晚到的那条 24bit 也要落盘。以前它只在内存里，宿主一重启就没了，
      // 于是同一首又得从 320k 重新熬一遍（酷狗那条腿要 5 秒，永远赶不上宿主那一轮）。
      var hn = 0;
      for (var hk in relayHiCache) {
        if (!Object.prototype.hasOwnProperty.call(relayHiCache, hk)) continue;
        if (hn >= 120) break;
        var he = relayHiCache[hk];
        if (!he || !he.value || !he.value.url) continue;
        if (now - (he.at || 0) >= RELAY_OK_MS) continue;
        out['hi|' + hk] = he;
        hn++;
      }
      coda.storage.set(RELAY_DISK_KEY, JSON.stringify(out));
    } catch (eDS) { }
  }

  function relayDiskTouch() {
    relayDiskDirty = true;
    if (relayDiskTimer) return;
    try {
      relayDiskTimer = setTimeout(function () { relayDiskTimer = null; relayDiskSave(); }, 1500);
    } catch (eDT) { relayDiskSave(); }
  }

  /** 4.6.6：启动时把上次留下的地址读回内存。读不动就算了，最坏跟以前一样。 */
  function relayDiskLoad() {
    if (relayDiskLoaded) return;
    relayDiskLoaded = true;
    var take = function (raw) {
      var obj = raw;
      if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch (eJ) { obj = null; } }
      if (!obj || typeof obj !== 'object') return;
      var now = Date.now(), n = 0;
      for (var k in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
        var e = obj[k];
        if (!e || !e.value || !e.value.url) continue;
        if (now - (e.at || 0) >= RELAY_OK_MS) continue;          // 半小时前的地址早就烂了
        if (k.indexOf('hi|') === 0) {
          var hid = k.slice(3);
          if (hid && !relayHiCache[hid]) { relayHiCache[hid] = e; n++; }
          continue;
        }
        if (relayCache[k]) continue;                             // 内存里这份更新，别盖回去
        relayCache[k] = e;
        relayCacheCount++;
        n++;
      }
      if (n) { try { coda.log.info('relay: 从磁盘恢复 ' + n + ' 条验过的地址'); } catch (eL) { } }
    };
    try {
      // 宿主的 storage 是同步的（get(key, 默认值) 直接返回），但留一条 async 的退路
      var p = coda.storage.get(RELAY_DISK_KEY, null);
      if (p && typeof p.then === 'function') p.then(take, function () { });
      else take(p);
    } catch (eDL) { }
  }

  /**
   * 3.4.4：缓存里的地址还活着吗？
   * 刚取到的（60 秒内）直接放行，别为每次重播多花一次往返；
   * 过期的当场按播放器身份叩一下，叩不动就返回 false，让上层清缓存重取。
   */
  async function relayCachedAlive(entry, force, tmo) {
    if (!entry || !entry.value || !entry.value.url) return true;
    if (!force && Date.now() - (entry.urlAt || entry.at || 0) <= RELAY_REPROBE_MS) return true;
    var pick = await lxProbeDetail(entry.value.url, Number(tmo) || 1800);
    if (pick && pick.ok) {
      entry.urlAt = Date.now();
      return true;
    }
    relayDeadStatus = (pick && pick.status) || 0;
    return false;
  }

  async function relayResolve(item, quality) {
    var id = relayItemKey(item);   // 4.6.7：id|指纹，聚合模式下各平台曲目共用缓存也不会互相顶掉
    var tGS0 = Date.now();         // 4.7.8：没找到时那行日志要报「整首花了多久」
    var tEnter = tGS0;             // 4.9.1：要母带时「多等一会儿」的总预算从进门算起
    var tReq0 = relayReqN;         // 4.6.8：这一首打出去多少请求，末尾那行日志要报
    relayReqB0 = tReq0;            // 4.7.4：预算也从这里算起
    var title = String((item && item.title) || '');
    relayStage = '拿歌名';
    relayCandN = 0;
    if (!title) {
      // 4.8.0：以前这里一声不响就回 null，真机上看到的是「0.0 秒失败、零日志」。
      logOnce('notitle:' + id, 'relay: 宿主给的这条没有歌名，认不了（id ' + (id || '空') + '）', 60 * 1000);
      return null;
    }
    var relayToken = relayEnter();   // 4.9.8：注册活跃 resolve，并发 >2 时本 resolve 可能被标记陈旧
    relayDiskLoad();     // 4.6.6：先把上次落盘的地址捞回来，命中就不必再搜
    trimSmallCaches();   // 4.9.4：顺手把几个没有上限的小缓存收一收（30 秒最多一次）
    relayMissBy = {};
    relayProvStat = {};
    relayLastNetDead = false;
    altWhy = {};
    altLastBy = '';
    lxUnverified = {};
    relayShortSkip = 0;
    relaySkipN = 0;
    relayCrossScriptSkip = 0;
    relayArtistSkip = 0;
    relayLastCover = '';
    relayLastVariants = '';
    relayLastTitleWhy = '';

    // 缓存要按「曲目 + 目标档位」分开存：不然换了档位再要流，还是把旧档的地址
    // 原样还给宿主，表现就是「点了音质没变化」。
    var ck = id ? (id + '|' + qualityWant(quality)) : '';
    var cached = ck ? relayCache[ck] : null;
    // 3.4.4：同一首、同一档，隔了 3 秒以上又来要一次 —— 这不是「预取后马上真播」
    // （那种 0~2 秒内两次），而是宿主在切音质/重试，说明上一条地址大概率播不出来。
    // 这时候别再把同一条地址递回去，直接换一家通道重新取。
    var nowAsk = Date.now();
    var lastAsk = ck ? (relayAskAt[ck] || 0) : 0;
    if (ck) {
      if (!relayAskAt[ck]) relayAskCount++;
      if (relayAskCount > 400) { relayAskAt = {}; relayAskCount = 1; }
      relayAskAt[ck] = nowAsk;
    }
    var retryAsk = !!(ck && lastAsk && (nowAsk - lastAsk) > 1200 && (nowAsk - lastAsk) < RELAY_OK_MS);
    if (retryAsk && !cached && id && relayHiCache[id]) {
      // 母带档的地址也可能只存在 hi 缓存里
      cached = { at: relayHiCache[id].at, urlAt: relayHiCache[id].urlAt, value: relayHiCache[id].value };
    }
    // 母带档：先看这首曲有没有现成的 24bit 地址（上一步在无损档取到的那条就是它）
    // 4.9.2：这里以前有个 `!cached` —— 母带档上一轮只拿到了 320k 时，那条 320k 也是按
    // 母带这个 key 存下的，于是下一次进来「有缓存」就 0.2 秒把 320k 又还回去，明明手里
    // 已经攥着那首的 24bit（晚到那条早就进了 hi 缓存）。现在只要缓存里那条不是母带，
    // 就优先用 hi 缓存里那条。
    if (id && qualityWant(quality) === 'flac24bit') {
      var hi = relayHiCache[id];
      var hiWins = !cached || !cached.value || streamRank(cached.value) < 3;
      if (hi && hiWins && Date.now() - hi.at < RELAY_OK_MS && hi.value && (!hi.value.cover || relayCoverOn())) {
        if (await relayCachedAlive(hi, retryAsk, retryAsk ? 1200 : 0)) {
          coda.log.info('relay: 命中缓存（同曲 24bit 复用' + (cached && cached.value ? '，优先于手里那条低档' : '') + '）', title);
          relayLeave(relayToken);
          return hi.value;
        }
        lgWarn('relay: 同曲 24bit 地址已失效（' + relayDeadNote() + '），换通道重取', title);
        altDemote = hi.value.ch || '';
        try { delete relayHiCache[id]; } catch (eHi) { }
      }
    }
    var cachedTtl = cached ? (Number(cached.ttl) || (cached.value ? RELAY_OK_MS : RELAY_MISS_MS)) : 0;
    if (cached && Date.now() - cached.at < cachedTtl) {
      if (cached.value && (!cached.value.cover || relayCoverOn())) {
        if (await relayCachedAlive(cached, retryAsk, retryAsk ? 1200 : 0)) {
          coda.log.info('relay: 命中缓存', title);
          relayLeave(relayToken);
          return cached.value;
        }
        // 3.4.4：缓存里的地址是一具死尸（酷我/QQ 的签名会自己烂掉），
        // 宿主切音质、重播都会照旧拿到它，于是每次都「音质切换失败」。
        // 这里当场判死：清缓存、把这家通道排到最后，重新走一遍搜索取流。
        lgWarn('relay: 缓存里的地址已失效（' + relayDeadNote() + '），换通道重取', title);
        altDemote = cached.value.ch || '';
        try { delete relayCache[ck]; } catch (eDel) { }
        relayCacheCount = Math.max(0, relayCacheCount - 1);
        if (id && relayHiCache[id] && relayHiCache[id].value === cached.value) {
          try { delete relayHiCache[id]; } catch (eDel2) { }
        }
        cached = null;
      } else if (!cached.value) {
        // 4.7.6：宿主重试同一首时这里会 0 秒返回失败，日志里以前一行都没有，
        // 看着像插件当场崩了。说明白：是上次的结论，什么时候再试。
        try {
          lgWarn('relay: 上次没找到，直接按缓存回绝（' + Math.max(0, Math.round((cachedTtl - (Date.now() - cached.at)) / 1000)) +
            ' 秒后再试）· ' + title + (cached.soft ? ' · 当时是通道没给地址' : ' · 当时各源都没这条'));
        } catch (eCm) { }
        relayLeave(relayToken);
        return null;
      }
      // 缓存里是翻唱、开关已经关了 → 当没命中，重新按当前开关算
    }

    var want = relayWant(item);
    if (!want) {
      // 4.8.0：认不了就回 null 以前也是静默的。歌名在、但艺人/时长组合被判成「认不了」时，
      // 真机日志里同样是「0.0 秒失败、零日志」。
      logOnce('nowant:' + id, 'relay: 这条的歌名/艺人凑不出可用的认歌条件《' + title + '》', 60 * 1000);
      relayLeave(relayToken);
      return null;
    }
    var tRank = Date.now();
    relayStage = '搜索';
    // 2.5.1：映匣的「认录音」跟自家搜索同时起跑。以前是自家候选全挂才开搜，真机日志里
    // 等于「搜索 828ms + 取流 807ms」，比自定义音源晚 0.3 秒出结果，宿主早用别人的源定案了，
    // 兜底永远白干。现在两边并行，结果仍然只在自家全挂、原站也不给地址时才采用。
    // 2.7.0：远端映匣那份兜底不再跑（宿主里一堆插件会抢，而且它的配置域名常被封）。
    // 换成插件内置的星海 / HYW / 安妮，候选一认出来就并行问地址。
    var ranked = await relayRankedCached(item, quickServe);
    var rankMs = Date.now() - tRank;
    relayStage = '取流';
    relayCandN = ranked.length;

    // 原版候选先抢，全挂了才轮到同曲录音：它永远不许抢在原版前面出声。
    // 1.6.9：以前这里按「前 8 条」截断，原版候选一多（网易云一次能给 8 条试听）
    // 就把排在后面的模糊候选全切掉了，档位等于白开。现在两类各自取前几条。
    // 两类各取前几条——原版、模糊同曲（3.9.0 起没有「同曲替身」这一档了）
    // 4.6.7：前 4 条候选按平台铺开，别让一家把名额吃光。网易云一次能回 8 条同名
    // （多是试听/翻唱以外的同曲条目），以前按分数截前 4 常常全是网易；网易一锁区、
    // 一风控，酷我/咪咕/汽水的候选一次都没上过赛道，然后整首报「取流超预算」。
    // 现在每家最多占 2 个名额，铺不满再从被挡下的按分数补。
    var picked = relayPickStreamCands(ranked);
    // 4.9.9：完整候选单独留一份。降档只把主竞速用的 originals 砍到 2 条，
    // 若这 2 条全挂，末尾还能回头补试被砍掉的候选，不至于因降档彻底取不到流。
    var fullOriginals = picked.originals, covers = picked.covers;
    var originals = fullOriginals;
    // 4.6.8：10 秒内已经在取第 3 首了，说明用户在连着切。这个节奏下把 4 条候选全问一遍
    // 只会把通道打到限速，反而连着几首都放不出来；留 2 条最强的，命中率差不多、请求少一半。
    var rushNow = relayRushNow() || relayToken.stale;
    if (rushNow) {
      originals = fullOriginals.slice(0, 2);
      coda.log.info('relay: 连着几首都不顺（切歌太快或取流超时），这一轮只试 2 条候选《' + title + '》');
    }
    var value = null;
    var tStream = Date.now();
    // 4.8.2：宿主把别的平台的曲目交进来时（platform 不是本插件自己），这一轮大约只等到
    // 1 秒上下，慢慢排队等于没上场。这类曲目一律「全员并发」：所有通道一次全发，
    // 候选放宽到 6 条，汽水那条兜底也提前到第一波。
    var quickServe = false;
    try {
      var pfIn = String((item && item.platform) || '');
      quickServe = !!pfIn && pfIn !== 'applemusic';
    } catch (eQs0) { quickServe = false; }
    // 3.2.0：映匣不再等所有人挂掉才上场——它跟自家地址、七个内置源**同时**去认录音、抢地址。
    // 真机上它给的是 874kbps 的 FLAC，跟内置源同档甚至更好，没有理由让它排在最后。
    var yxP = null;
    try {
      var yxArtists = (item && item.artists) || [], yxNames = [];
      for (var yai0 = 0; yai0 < yxArtists.length; yai0++) {
        if (yxArtists[yai0] && yxArtists[yai0].name) yxNames.push(String(yxArtists[yai0].name));
        else if (typeof yxArtists[yai0] === 'string') yxNames.push(yxArtists[yai0]);
      }
      var yxBudget0 = Math.max(tStream + RELAY_STREAM_BUDGET_MS, Date.now() + yxFallbackBudgetMs(quality));
      coda.log.info('取流: 一起问所有音源《' + title + '》（' + qualityWant(quality) + ' 档）');
      yxP = yxResolve({ title: title, artists: yxNames, ms: want.ms }, yxBudget0, quality)
        .then(function (h) { return h ? yxWrap(h) : null; })
        .catch(function () { return null; });
    } catch (eYx0) { yxP = null; }
    // 4.8.2：这类曲目本来就来自汽水，它的搜索最快、独占曲只有它有——以前排到「谁都没给地址」
    // 才问，等它上场宿主早收摊了。现在第一波就发，和其它腿一起抢。
    var qsP = null;
    if (quickServe) {
      try {
        qsP = relayQsRescue(item, want, ranked, tStream + RELAY_STREAM_BUDGET_MS + 1200, quality)
          .catch(function () { return null; });
      } catch (eQp) { qsP = null; }
    }
    var ownP = relayFirstStream(originals.slice(0, 4), tStream + RELAY_STREAM_BUDGET_MS, want.ms);
    // 内置源：候选刚认出来就并行问，不排到自家搜完之后（自家那条 VIP/风控经常要等满 2.6s）
    var lxP = null;
    try {
      lxP = relayAltPass(originals, tStream + RELAY_STREAM_BUDGET_MS + 2600, quality, quickServe);
    } catch (eLxP) { lxP = null; }
    // 3.7.0：网易云直连也上同一条赛道——它给的是 320k 直链、不用中转，比七个 lx 源更快落到 320k
    var wyP = null;
    try {
      // 4.9.4：把候选池里已经认出来的网易条目直接交给直连那条腿，别让它再搜一遍
      var wyKnown = [];
      for (var wk0 = 0; wk0 < originals.length && wyKnown.length < 2; wk0++) {
        var oc0 = originals[wk0];
        if (oc0 && oc0.provider === 'netease' && oc0.id) {
          wyKnown.push({ id: oc0.id, title: oc0.title || '', artists: oc0.artists || [], ms: oc0.ms || 0 });
        }
      }
      wyP = wyResolve({ title: title, artists: yxNames, ms: want.ms },
        Math.max(tStream + RELAY_STREAM_BUDGET_MS, Date.now() + 2400), quality, wyKnown)
        .then(function (h) { return h ? wyWrap(h) : null; })
        .catch(function () { return null; });
    } catch (eWy0) { wyP = null; }
    var hits = null;
    if (lxP || yxP || wyP || qsP) {
      // 2.8.0：自家地址和内置源并行，但按音质定案（128k 不抢无损）；3.2.0 起映匣也在这条赛道上
      var racers = [ownP];
      if (lxP) racers.push(lxP);
      if (yxP) racers.push(yxP);
      if (wyP) racers.push(wyP);
      if (qsP) racers.push(qsP);
      // 4.8.1：宿主把别的平台的曲目交进来时那一轮大约只等到 1 秒；先交一份能播的，
      // 晚到的更高档留在缓存里，用户切档/重播立刻拿到。
      // 4.9.1：宿主期望母带（24bit）时，别让 320k 那条以 150ms 的速度抢先定案
      // 5.4.1：期望无损/母带时，等那条能出无损的腿把话说完（有上限），不再按 1100ms 抢跑
      var qwNow = '320k';
      try { qwNow = qualityWant(quality); } catch (eWH) { qwNow = '320k'; }
      var wantHiNow = qwNow !== '320k' && qwNow !== '128k';
      var hiIdx = lxP ? racers.indexOf(lxP) : -1;
      var hiUntilMs = 0;
      // 母带：等到进门后的母带预算；无损：取流段再给 2.6 秒，够无损腿回话又不把人拖在等待里
      if (qwNow === 'flac24bit') hiUntilMs = tEnter + LX_MASTER_WAIT_MS;
      else if (wantHiNow) hiUntilMs = tStream + 2600;
      // 5.4.2：把「期望档」传进去——到了这一档就立刻定案，不再空等到 grace
      var wantRankNow = qwNow === '128k' ? 1 : (qwNow === '320k' ? 2 : 3);
      hits = await raceSources(racers, 1100, quickServe, hiUntilMs, hiIdx, wantRankNow);
      if (quickServe && hits) {
        relayParkHi(racers, relayItemKey(item), title);
        if (streamRank(hits.stream) < 3) {
          logOnce('fast:' + relayItemKey(item), 'relay: 等到' + (Date.now() - tEnter) + 'ms 母带还没回来，'
            + '先把能播的交上去（' + (hits.quality || '未知档') + '）《' + title + '》', 60 * 1000);
        }
      }
    } else {
      hits = await ownP;
    }
    if (!hits) {
      // 2.4.25：原站认得出这条录音却不给地址（VIP 独占/锁区/风控）时，拿它的 id
      // 去问第三方解析通道。匹配没变，只是把同一条录音换成一条能播的地址。
      hits = await relayAltPass(originals, Math.min(Date.now() + 3200, tStream + RELAY_STREAM_BUDGET_MS + 2600), quality, quickServe);
    }
    // 4.6.7：谁都没给地址时，汽水是唯一还没被问过的一家——它的独占曲（新歌、说唱、
    // 网络热歌）在别家平台根本不存在。以前只在「一条候选都没有」时搜它；候选有、
    // 地址全挂（锁区/VIP/风控）时它根本不上场，这一整片歌就这么漏了。
    if (!hits) {
      hits = await relayQsRescue(item, want, ranked, tStream + RELAY_STREAM_BUDGET_MS + 2400, quality);
    }
    if (!hits && covers.length) {
      // 2.4.12：外区先空出 1.2 秒。宿主是并行问一圈的（内置平台 + 第三方脚本），
      // 我们秒回「同曲他人录音」会把它正在解析的正版挤掉（日志里 race winner=official、
      // 播放条标「模糊」就是这么来的）。国区/港区自家有源，不空这一秒。
      try {
        var sfW = sfNowSync();
        if (relayFuzzyOn() && sfW && !/^(cn|hk)$/.test(sfW)) {
          await new Promise(function (r) { setTimeout(r, 1200); });
          lgWarn('relay: 外区原版无地址，先让第三方音源试 1.2s，再用模糊');
        }
      } catch (eW) { }
      hits = await relayFirstStream(covers.slice(0, 3), Math.max(Date.now() + 1500, tStream + RELAY_STREAM_BUDGET_MS));
    }
    // 3.2.0：映匣那一枪早在上面就打出去了，这里不重发请求，只是把它还没等完的结果收一下。
    if (!hits && yxP) {
      try {
        var yxLate = await yxP;
        if (yxLate) { hits = yxLate; coda.log.info('取流: 《' + title + '》最后由备用通道给出地址'); }
      } catch (eYF) { }
    }
    if (!hits && wyP) {
      try {
        var wyLate = await wyP;
        if (wyLate) { hits = wyLate; coda.log.info('取流: 《' + title + '》最后由网易云直连给出地址'); }
      } catch (eWyF) { }
    }
    // 4.9.9：降档（rushNow/stale）把主竞速砍到 2 条，这 2 条连同常规兜底全挂时，
    // 出声优先——回头补试被砍掉的候选（仍走信号量，给一个有限 deadline 不无限等）。
    // 正常情况下 2 条就能命中，不会走到这，降档省请求的收益不变。
    if (!hits && fullOriginals.length > originals.length) {
      var lateRest = fullOriginals.slice(originals.length);
      try {
        coda.log.info('取流: 降档 2 条全挂，补试剩余 ' + lateRest.length + ' 条候选《' + title + '》');
        hits = await relayAltPass(lateRest, Date.now() + 2600, quality, quickServe);
      } catch (eLate) { hits = null; }
    }
    var streamMs = Date.now() - tStream;
    if (hits && hits.stream && hits.stream.url) {
      var cand = hits.cand, stream = hits.stream;
      value = {
        url: stream.url,
        quality: stream.quality || 'standard',
        format: stream.format || 'mp3',
        bitrate: stream.bitrate || undefined,
        durationMs: cand.ms || want.ms || undefined,
        title: relayProviderName(cand.provider) +
          (hits.viaAlt ? (' · ' + hits.viaAlt) : '') +
          (cand.coverOnly ? relayCoverLabel(cand)
            : cand.lenient ? (/live|现场|演唱会|concert/i.test(cand.title) ? ' · 现场版' : ' · 替代版') : ''),
        cover: !!cand.coverOnly,
        coverFuzzy: !!cand.coverFuzzy,
        ch: hits.viaAlt || '',      // 3.4.4：这条地址是哪家通道给的，坏了下次把它排最后
      };
      // 3.1.2：落地后对一次账——用文件大小和码率估真实时长，和曲目时长差得多就写日志，
      // 下次再遇到「听着像广告」能直接从日志指到是哪条通道给的。
      try {
        var estBytes = Number(stream.expectBytes) || Number(stream.size) || Number(stream.bytes) || 0;
        var estBr = Number(stream.bitrate) || 0;
        var estSec = (estBytes > 0 && estBr > 0) ? Math.round(estBytes * 8 / estBr) : 0;
        var trackSec2 = Math.round((Number(value.durationMs) || 0) / 1000);
        if (estSec > 0 && trackSec2 > 0 && Math.abs(estSec - trackSec2) > Math.max(12, trackSec2 * 0.2)) {
          coda.log.info('relay: 时长对不上（估 ' + estSec + 's / 曲目 ' + trackSec2 + 's）· ' + value.title);
        }
      } catch (eDg) { }
      if (hits.viaAlt) {
        // 一行：谁认的、哪个内置源给的、从认出来到拿到地址用了多久
        try {
          lgWarn('内置源：《' + want.title + '》→ ' + relayProviderName(cand.provider) + ' ' + hits.viaAlt +
            '《' + cand.title + '》· ' + (stream.quality === 'jymaster' ? '母带 24bit' : stream.quality === 'hires' ? 'Hi-Res 24bit' : stream.quality === 'lossless' ? '无损' : stream.quality === 'exhigh' ? '320k' : stream.quality === 'standard' ? '128k' : stream.quality) +
            (hits.kbps ? (' ' + hits.kbps + 'kbps') : '') +
            ' · ' + ((Date.now() - tRank) / 1000).toFixed(1) + 's');
        } catch (eLg) { }
      }
      if (cand.coverOnly) {
        lgWarn('relay: 原版无源，按「模糊」接了同曲录音（不是本尊）', cand.title, '|', cand.artists.join('/'),
          cand.coverFuzzy
            ? '（歌名只是近似，播放条标 · 模糊·近似）'
            : '（播放条已标 · 模糊）');
      } else {
        coda.log.info('relay: 接力到', value.title, '|', cand.title, '|', cand.artists.join('/'));
      }
      // 放谁的音，就给谁的词；表跟着 relayCache 一起封顶，长播不涨内存
      if (id) {
        if (relayPickedCount > 200 && !relayPicked[id]) {
          relayPicked = {};
          relayPickedCount = 0;
        }
        if (!relayPicked[id]) relayPickedCount++;
        relayPicked[id] = cand;
      }
    } else if (ranked.length) {
      // 一个都没拿到地址：按源记一笔，日志里说明白是哪几家没给
      for (var mk = 0; mk < ranked.length && mk < 4; mk++) {
        var pn = relayProviderName(ranked[mk].cand.provider);
        relayMissBy[pn] = (relayMissBy[pn] || 0) + 1;
      }
      coda.log.info('relay: 取流超预算，交回宿主换源', title);
    }
    try {
      // 2.4.24：候选 0 时把那几条「标题沾边但被拒」的候选带出来，省得只知道 0。
      // 2.4.25：再带上「各源到底搜到几条」和「通道各给了什么理由」，一眼看出断在哪一环。
      var zeroNote = '';
      if (!ranked.length) {
        // 3.4.6：先把「我们要找的原唱长什么样」写出来（署名/时长），再列同名候选。
        // 真机上「候选 0」十次有九次是搜到一堆别人的同名版本，以前日志里看不出来。
        if (relayLastWantNote) zeroNote = ' · ' + relayLastWantNote;
        if (relayExactMiss) zeroNote += ' · 同名但被拒 ' + relayExactMiss + ' 条（' + relayExactList + '）';
        else if (relayLastClose) zeroNote += ' · 近似被拒 ' + relayLastClose;
        else if (relayLastCover) zeroNote += ' · 只有 ' + relayLastCover;
        zeroNote += ' · 各源 ' + relayPoolNote();
      } else if (!value) {
        zeroNote = ' · 通道 ' + relayAltNote();
      }
      // 4.8.0：这一行以前是 info，导出的日志只收 warn 以上，于是「搜了几毫秒、取流几毫秒、
      // 打出去几个请求」在真机日志里一行都没有——每次只能看到宿主那句「没有找到同一首歌」。
      // 改成 warn，按同一首 60 秒去重（宿主重试十次也只留一行）。
      // 5.0.0：relayReqN 是全局计数，快速切歌时别的 resolve 的请求也会算进来，
      // 于是出现「请求 66 个（上限 64）」这种自相矛盾的行。超了就别再声称上限。
      var reqN = relayReqN - tReq0;
      logOnce('cost:' + (id || title),
        'relay 用时：搜索 ' + rankMs + 'ms · 取流 ' + streamMs + 'ms（候选 ' + ranked.length +
        ' · 跨区标题 ' + (relayLastVariants || '无') + zeroNote + '）· 请求 ' + reqN +
        ' 个' + (reqN > RELAY_REQ_BUDGET ? '（含并发）' : '（上限 ' + RELAY_REQ_BUDGET + '）') +
        (relaySkipN > 0 ? ' · 收工后少开 ' + relaySkipN + ' 条' : '') +
        '《' + title + '》', 60 * 1000);
    } catch (e0) { }
    // 4.6.6：把这些零碎的单源情况压成最多两行——哪几家「给了地址但没验过」、
    // 跳过了几条只给片段的候选。以前是一家里一行，一首歌能刷掉四五行日志。
    try {
      var lxNote = '';
      for (var lu in lxUnverified) {
        if (!Object.prototype.hasOwnProperty.call(lxUnverified, lu)) continue;
        lxNote += (lxNote ? '/' : '') + lu + (lxUnverified[lu] > 1 ? '×' + lxUnverified[lu] : '');
      }
      if (lxNote) coda.log.info('内置源：这轮有地址没验过 —— ' + lxNote + '（播放器原生取流多半还能播）');
      if (relayShortSkip) coda.log.info('relay: 跳过 ' + relayShortSkip + ' 条只给片段的候选（广告/试听）');
    } catch (eNoise) { }

    
    altDemote = '';   // 3.4.4：降级只管这一轮，别渗到别的歌
    // 4.7.8：候选 0 条有两种完全不同的原因——各家都回了 0 条（这条真没有，锁 5 分钟合理），
    // 和各家一个都没答上来（网络崩了，锁 5 分钟等于白白放弃这首歌）。
    try {
      if (!value && !ranked.length) {
        var plND = relayProviderList(), rowsND = 0, errND = 0, askND = 0;
        for (var pND = 0; pND < plND.length; pND++) {
          var stND = relayProvStat[plND[pND]];
          if (!stND) { rowsND += 1; continue; }   // 没轮上就还有希望，别当网络崩
          askND++;
          rowsND += stND.n;
          errND += stND.err;
        }
        relayLastNetDead = rowsND === 0 && errND > 0 && errND >= askND;
      }
    } catch (eND) { }
    if (ck) {
      if (relayCacheCount > 400 && !relayCache[ck]) {
        relayLruTrim(relayCache, 300);
        var live = 0;
        for (var kc in relayCache) if (Object.prototype.hasOwnProperty.call(relayCache, kc)) live++;
        relayCacheCount = live;
      }
      if (!relayCache[ck]) relayCacheCount++;
      relayCache[ck] = {
        at: Date.now(), urlAt: Date.now(), value: value,
        // 4.7.6：没拿到地址时按原因给寿命——通道抽风只锁 1 分钟，真没这条才锁 5 分钟
        ttl: value ? RELAY_OK_MS : ((relayLastNetDead || ranked.length) ? RELAY_SOFT_MISS_MS : RELAY_MISS_MS),
        soft: !value && (relayLastNetDead || ranked.length > 0),
      };
      if (value && value.url) relayDiskTouch();      // 4.6.6：真拿到地址才值得落盘
      // 只认真正的 24-bit（16bit flac 的 altRank 也是 3，但它不是 24bit，不能顶替母带）
      if (id && value && /^(jymaster|hires)$/i.test(String(value.quality || ''))) {
        relayHiCache[id] = { at: Date.now(), value: value };
      }
    }
    if (!value) {
      // 两种情况要分开写：一个是平台上根本没有这条录音，一个是有但拿不到播放地址。
      // 后者（版权独占、只有试听、未登录风控）换源还有救，前者只能认了。
      var missNote = relayMissNote();
      if (relayCrossScriptSkip) {
        missNote = (missNote ? missNote + '；' : '') + '另有 ' + relayCrossScriptSkip + ' 条中文翻唱按「跨语言」否掉';
      }
      // 2.4.9：外区的华语版权曲（周杰伦这类）在免登录源上全是付费墙，
      // 与其只报「拿不到地址」，不如把唯一的合法出路写清楚：菜单里 QQ 扫码登录。
      var qqHint = '';
      if (!qqLoggedInSafe()) {
        try {
          if ((relayMissBy['酷狗'] || 0) > 0 || ranked.length) {
            qqHint = '；这条大概率只在 QQ 音乐有正版，可在搜索框输入「QQ 登录」扫码后再放';
          }
        } catch (eQ) { }
      }
      // 4.7.8：这两句原来是 info，导出的日志里一行都没有——真机上同一首歌连续十次
      // 「没有找到同一首歌」，是搜索超时、还是各源都回了 0 条，事后完全看不出来。
      // 现在用 warn 打，并且按同一首 90 秒去重（宿主重试十次也只留一句），
      // 同时把每家这轮回了几条、有没有问崩带上。
      var provNote = relayProvNote();
      var tookMs = Date.now() - tGS0;
      var missLine = ranked.length
        ? ('relay: 找到 ' + ranked.length + ' 个同曲候选，但没有可播地址（' + (missNote || '版权独占或风控') + '）' + qqHint)
        : ('relay: 各家都没搜到这条录音（' + provNote + '）' +
          (relayLastCover ? ('；平台上只有翻唱/他人同名曲（' + relayLastCover +
            '），署名不是本尊，不放') : '') +
          (relayLastClose ? ('；标题沾边被拒：' + relayLastClose) : ''));
      logOnce('miss:' + (id || title), missLine + ' · 用时 ' + tookMs + 'ms《' + title + '》', 90 * 1000);
    }
    relayLeave(relayToken);
    return value;
  }

  // ---- relay 歌词 ----------------------------------------------------------
  // 宿主把 AM 曲目的 ownSong 交给 getLyrics，只要这里给出词就按 matchedByID
  // 采信。跨源接力播出来的歌，AM 上往往根本没有这条录音，词自然也空；
  // 所以去「实际出声的那个平台」取同一条录音的词，音和词才对得上。

  var RELAY_LYR_OK_MS = 30 * 60 * 1000;
  var RELAY_LYR_MISS_MS = 5 * 60 * 1000;
  var RELAY_LYR_BUDGET_MS = 5000;
  var relayLyricCache = {};
  var relayLyricCacheCount = 0;

  /** base64 → UTF-8 文本（宿主 V8 里有 atob，Node 里两者都在；都没有就交给 Buffer） */
  function kgB64Text(b64) {
    var raw = '';
    try { if (typeof atob === 'function') raw = atob(b64); } catch (e1) { raw = ''; }
    if (!raw && typeof Buffer !== 'undefined') {
      try { return Buffer.from(b64, 'base64').toString('utf8'); } catch (e2) { return ''; }
    }
    if (!raw) return '';
    try { if (typeof escape === 'function') return decodeURIComponent(escape(raw)); } catch (e3) { }
    return raw;
  }

  /**
   * 酷狗歌词（2.4.9）：网易没有周杰伦、英皇、部分港台版权，外区的华语歌在网易
   * 只能搜到翻唱，词自然对不上；酷狗有这些版权曲的官方词，按 hash 一问就有。
   * 两步：krcs 换候选 → lyrics.kugou.com 取 base64 的 LRC。
   */

  // ---- 纯 JS zlib inflate + 酷狗 KRC 解码（3.4.0）----
  // 宿主（JavaScriptCore）没有 zlib，也没有 DecompressionStream 保证，自己实现一份。
  function zlibInflate(u8) {
    var p = 0;
    var cmf = u8[0], flg = u8[1];
    if ((cmf & 0x0f) !== 8 || ((cmf << 8) + flg) % 31 !== 0) throw new Error('bad zlib head');
    p = 2;
    if (flg & 0x20) p += 4;
    var out = [], olen = 0;
    var bitBuf = 0, bitCnt = 0;
    function bit() {
      if (!bitCnt) { bitBuf = u8[p++]; bitCnt = 8; }
      var b = bitBuf & 1; bitBuf >>= 1; bitCnt--; return b;
    }
    function bits(n) { var v = 0; for (var i = 0; i < n; i++) v |= bit() << i; return v; }
    var LBASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
    var LEXT = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
    var DBASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
    var DEXT = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
    function tree(lengths, num) {
      var counts = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], i;
      for (i = 0; i < num; i++) counts[lengths[i]]++;
      counts[0] = 0;
      var offs = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], sum = 0;
      for (i = 1; i < 16; i++) { offs[i] = sum; sum += counts[i]; }
      var sym = new Array(sum), t = offs.slice();
      for (i = 0; i < num; i++) if (lengths[i]) sym[t[lengths[i]]++] = i;
      return { counts: counts, sym: sym };
    }
    function dec(t) {
      var code = 0, first = 0, index = 0;
      for (var len = 1; len < 16; len++) {
        code |= bit();
        var count = t.counts[len];
        if (code - first < count) return t.sym[index + (code - first)];
        index += count; first = (first + count) << 1; code <<= 1;
      }
      throw new Error('bad huffman');
    }
    var fixL = null, fixD = null;
    function fixed() {
      if (!fixL) {
        var l = new Array(288), d = new Array(30), i;
        for (i = 0; i < 144; i++) l[i] = 8;
        for (; i < 256; i++) l[i] = 9;
        for (; i < 280; i++) l[i] = 7;
        for (; i < 288; i++) l[i] = 8;
        for (i = 0; i < 30; i++) d[i] = 5;
        fixL = tree(l, 288); fixD = tree(d, 30);
      }
    }
    var ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
    var last = 0;
    do {
      last = bit();
      var type = bits(2);
      if (type === 0) {
        bitCnt = 0;
        var len = u8[p] | (u8[p + 1] << 8);
        p += 4;
        for (var s = 0; s < len; s++) out[olen++] = u8[p++];
        continue;
      }
      var lt, dt;
      if (type === 1) { fixed(); lt = fixL; dt = fixD; }
      else if (type === 2) {
        var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        var clen = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], i2;
        for (i2 = 0; i2 < hclen; i2++) clen[ORDER[i2]] = bits(3);
        var ct = tree(clen, 19);
        var lens = [], n = hlit + hdist;
        while (lens.length < n) {
          var sym = dec(ct);
          if (sym < 16) lens.push(sym);
          else if (sym === 16) {
            var prev = lens[lens.length - 1], rep = 3 + bits(2);
            while (rep--) lens.push(prev);
          } else if (sym === 17) {
            var r17 = 3 + bits(3); while (r17--) lens.push(0);
          } else {
            var r18 = 11 + bits(7); while (r18--) lens.push(0);
          }
        }
        lt = tree(lens.slice(0, hlit), hlit);
        dt = tree(lens.slice(hlit, n), hdist);
      } else throw new Error('bad block');
      for (;;) {
        var s2 = dec(lt);
        if (s2 < 256) { out[olen++] = s2; continue; }
        if (s2 === 256) break;
        s2 -= 257;
        var l2 = LBASE[s2] + bits(LEXT[s2]);
        var ds = dec(dt);
        var dist = DBASE[ds] + bits(DEXT[ds]);
        var from = olen - dist;
        for (var k = 0; k < l2; k++) out[olen++] = out[from + k];
      }
    } while (!last);
    return out;
  }

  var KRC_KEY = [0x40,0x47,0x61,0x77,0x5E,0x32,0x74,0x47,0x51,0x36,0x31,0x2D,0xCE,0xD2,0x6E,0x69];
  var B64CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64Bytes(s) {
    var clean = String(s || '').replace(/[^A-Za-z0-9+/=]/g, '');
    var out = [], buf = 0, bitsN = 0;
    for (var i = 0; i < clean.length; i++) {
      var ch = clean.charAt(i);
      if (ch === '=') break;
      var v = B64CH.indexOf(ch);
      if (v < 0) continue;
      buf = (buf << 6) | v; bitsN += 6;
      if (bitsN >= 8) { bitsN -= 8; out.push((buf >> bitsN) & 0xff); }
    }
    return out;
  }
  /** 字节数组 → 字符串（UTF-8）。KRC 歌词解压、内置音源解包都用它。
   *  4.6.0：以前是「拼成 %XX 串再 decodeURIComponent」，遇到 ED A0 80 这类
   *  代理区字节序列会整条抛错，返回空串（星尘、裤佬两个音源就这样解不出来）。
   *  改成按码点自己拼，坏字节只烂一个字。 */
  function u8ToStr(u8) {
    var n = u8.length, i = 0, parts = [], chunk = [];
    var REPL = 0xfffd;
    while (i < n) {
      var b = u8[i], cp = REPL, len = 1;
      if (b < 0x80) { cp = b; }
      else if (b >= 0xc2 && b <= 0xdf && i + 1 < n && (u8[i + 1] & 0xc0) === 0x80) {
        cp = ((b & 0x1f) << 6) | (u8[i + 1] & 0x3f); len = 2;
      } else if (b >= 0xe0 && b <= 0xef && i + 2 < n &&
        (u8[i + 1] & 0xc0) === 0x80 && (u8[i + 2] & 0xc0) === 0x80) {
        cp = ((b & 0x0f) << 12) | ((u8[i + 1] & 0x3f) << 6) | (u8[i + 2] & 0x3f); len = 3;
      } else if (b >= 0xf0 && b <= 0xf4 && i + 3 < n &&
        (u8[i + 1] & 0xc0) === 0x80 && (u8[i + 2] & 0xc0) === 0x80 && (u8[i + 3] & 0xc0) === 0x80) {
        cp = ((b & 0x07) << 18) | ((u8[i + 1] & 0x3f) << 12) | ((u8[i + 2] & 0x3f) << 6) | (u8[i + 3] & 0x3f);
        len = 4;
      }
      i += len;
      // 过长编码 / 代理区 / 超出码点范围一律当坏字
      if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || (len === 3 && cp < 0x800) || (len === 4 && cp < 0x10000)) cp = REPL;
      if (cp > 0xffff) {
        cp -= 0x10000;
        chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      } else chunk.push(cp);
      if (chunk.length >= 8192) {
        parts.push(String.fromCharCode.apply(null, chunk));
        chunk = [];
      }
    }
    if (chunk.length) parts.push(String.fromCharCode.apply(null, chunk));
    return parts.join('');
  }

  function krcDecode(b64) {
    var raw = b64Bytes(b64);
    if (raw.length < 12) return '';
    if (!(raw[0] === 0x6b && raw[1] === 0x72 && raw[2] === 0x63 && raw[3] === 0x31)) return '';
    var body = raw.slice(4);
    var plain = new Array(body.length);
    for (var i = 0; i < body.length; i++) plain[i] = body[i] ^ KRC_KEY[i % 16];
    return u8ToStr(zlibInflate(plain));
  }

  /**
   * 词库第一行常是「歌名 - 歌手」这类标题，不是歌词（酷狗 KRC 六首实测全都有）。
   * 只掐开头 1.2 秒内、带横杠、40 字以内的那一行，正常歌词不会长这样。
   */
  function lyricTitleLine(startMs, plain) {
    if (startMs > 1200) return false;
    var s = String(plain || '').trim();
    if (!s || s.length > 40) return false;
    return /[-\u2013\u2014]/.test(s);
  }

  /** KRC 文本 → 插件自己的 { lrc, yrc }：行首 `[start,dur]`，词级 `<偏移,dur,0>字` */
  function krcLyric(text) {
    var rows = String(text || '').split('\n'), lrc = [], yrc = [], hit = 0;
    function ms(n) { return Math.max(0, Math.round(Number(n) || 0)); }
    function stamp(t) {
      var s = Math.floor(t / 1000), m = Math.floor(s / 60);
      var sec = s % 60, cs = Math.floor((t % 1000) / 10);
      return '[' + (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec + '.' + (cs < 10 ? '0' : '') + cs + ']';
    }
    for (var i = 0; i < rows.length; i++) {
      var m = /^\[(\d+),(\d+)\]((?:<\d+,\d+,\d+>[^<]*)*)\s*$/.exec(String(rows[i] || '').trim());
      if (!m) continue;
      var ls = ms(m[1]), ld = ms(m[2]), body = m[3];
      if (!body) continue;
      var cells = '', plain = '', any = false, re = /<(\d+),(\d+),\d+>([^<]*)/g, mm;
      while ((mm = re.exec(body))) {
        var ws = ls + ms(mm[1]);
        cells += '(' + ws + ',' + ms(mm[2]) + ')' + mm[3];
        plain += mm[3];
        if (mm[3].replace(/\s/g, '')) any = true;
      }
      if (!any) continue;                       // 只有标记没有字 = 间奏
      if (lyricTitleLine(ls, plain)) continue;  // 「歌名 - 歌手」标题行，不是歌词
      lrc.push(stamp(ls) + plain);
      yrc.push('[' + ls + ',' + ld + ']' + cells);
      hit++;
    }
    if (!lrc.length) return null;
    return { lrc: lrc.join('\n'), yrc: yrc.join('\n') };
  }

  async function kgLyric(hash, timeoutMs) {
    if (!hash) return null;
    var tmo = timeoutMs || 6000;
    var r1 = await relayFetch('https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=&hash=' +
      encodeURIComponent(hash), {
      timeout: tmo,
      headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://m.kugou.com/' },
    });
    var c = ((r1.json && r1.json.candidates) || [])[0];
    if (!c || !c.id || !c.accesskey) return null;
    // 优先挑「官方推荐歌词」，别人上传的错词排在后面
    var cands = (r1.json.candidates || []).slice(0, 3);
    for (var i = 0; i < cands.length; i++) {
      var it = cands[i];
      if (!it || !it.id || !it.accesskey) continue;
      // 3.4.0：先要 krc（带词级时间，解出来就是逐字），拿不到再退 lrc（行级）。
      // krc 是「krc1 + 16 字节异或 + zlib」，宿主管道里没有 zlib，用插件自带的 inflate 解。
      var rk = await relayFetch('https://lyrics.kugou.com/download?ver=1&client=pc&id=' +
        encodeURIComponent(it.id) + '&accesskey=' + encodeURIComponent(it.accesskey) + '&fmt=krc&charset=utf8', {
        timeout: tmo,
        headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://m.kugou.com/' },
      });
      var kb64 = String((rk.json && rk.json.content) || '');
      if (kb64) {
        var kres = null;
        try { kres = krcLyric(krcDecode(kb64)); } catch (eK) { kres = null; }
        if (kres && kres.lrc) return kres;
      }
      var r2 = await relayFetch('https://lyrics.kugou.com/download?ver=1&client=pc&id=' +
        encodeURIComponent(it.id) + '&accesskey=' + encodeURIComponent(it.accesskey) + '&fmt=lrc&charset=utf8', {
        timeout: tmo,
        headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://m.kugou.com/' },
      });
      var b64 = String((r2.json && r2.json.content) || '');
      if (!b64) continue;
      var text = '';
      try {
        text = kgB64Text(b64);
      } catch (eD) { text = ''; }
      if (!text) continue;
      // 酷狗的词头带 [id:]/[ti:]，时间轴是标准 LRC，直接可用
      if (/\[\d{1,2}:\d{2}/.test(text)) return { lrc: text };
    }
    return null;
  }

  // ---- 汽水音乐逐字词（3.4.8）---------------------------------------------
  // 汽水的词同样是「行首 [start,dur] + 每字 <偏移,时长,0>」，跟酷狗 KRC 同构，
  // 但它不按 hash 索引：得先按「歌名 + 艺人」搜到 item_id，再拿 track 详情里的 lyric。
  // 免费、不用登录；坑是结果里混着大量 UGC 片段（晴天 搜出来全是 179s 的裁剪版），
  // 所以必须先卡「曲长吻合」，取词后再卡「时间轴铺满整曲」，两关都过才用。
  var QS_SEARCH_API = 'https://api-vehicle.volcengine.com/v2/search/type';
  var QS_TRACK_API = 'https://beta-luna.douyin.com/luna/h5/track';
  var QS_SEO_API = 'https://beta-luna.douyin.com/luna/h5/seo_track';
  var QS_HEADERS = { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://music.douyin.com/' };
  var QS_MISS_MS = 5 * 60 * 1000;    // 5.1.3：原来 20 分钟，一次网络抖动就锁死半小时，改成 5 分钟
  var LRCLIB_BASE = 'https://lrclib.net/api';
  var lrclibBad = 0;                 // lrclib 整个服务不通时的冷却，别每首歌都去撞
  var LRCLIB_BAD_MS = 10 * 60 * 1000;
  var qsMiss = {};

  /** 汽水词文本 → { lrc, yrc? }；只要有一行没有词级打点，就整体退成行级（不能半逐字） */
  function qishuiLyric(text) {
    var rows = String(text || '').split('\n'), lrc = [], yrc = [], tagged = 0;
    function stamp(t) {
      var s = Math.floor(t / 1000), m = Math.floor(s / 60), sec = s % 60, cs = Math.floor((t % 1000) / 10);
      return '[' + (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec + '.' + (cs < 10 ? '0' : '') + cs + ']';
    }
    for (var i = 0; i < rows.length; i++) {
      var m = /^\[(\d+),(\d+)\]([\s\S]*)$/.exec(String(rows[i] || '').trim());
      if (!m) continue;
      var ls = Math.round(Number(m[1]) || 0), ld = Math.round(Number(m[2]) || 0), body = m[3] || '';
      if (!body) continue;
      var cells = '', plain = '', any = false, re = /<(\d+),(\d+),\d+>([^<]*)/g, mm;
      while ((mm = re.exec(body))) {
        cells += '(' + (ls + Math.round(Number(mm[1]) || 0)) + ',' + Math.round(Number(mm[2]) || 0) + ')' + mm[3];
        plain += mm[3];
        if (mm[3].replace(/\s/g, '')) any = true;
      }
      if (!plain) plain = body.replace(/<\d+,\d+,\d+>/g, '');
      if (!plain.replace(/\s/g, '')) continue;   // 只有标记没有字 = 间奏
      if (lyricTitleLine(ls, plain)) continue;   // 「歌名 - 歌手」标题行
      lrc.push(stamp(ls) + plain);
      if (any) { yrc.push('[' + ls + ',' + ld + ']' + cells); tagged++; }
    }
    if (!lrc.length) return null;
    return { lrc: lrc.join('\n'), yrc: (tagged >= 2 && tagged === lrc.length) ? yrc.join('\n') : '' };
  }

  /**
   * 按「歌名 + 艺人」在汽水找同一条录音的词。
   * wantMs 是当前这条录音的时长：搜索候选要差 ≤3.5 秒，词的时间轴还要铺到 75% 以上、
   * 且不能超出整曲 8 秒 —— 片段版和拼接版都在这两关被刷掉。
   */
  async function qishuiWordLyric(title, artists, wantMs, timeoutMs) {
    var name = String(title || '').trim();
    if (!name) return null;
    var artist = String((artists && artists[0]) || '').trim();
    var ck = 'qs|' + relayTitleKey(name) + '|' + (wantMs ? Math.round(wantMs / 1000) : 0) + '|' + artist;
    if (qsMiss[ck] && Date.now() - qsMiss[ck] < QS_MISS_MS) return null;
    var tmo = Math.max(1800, timeoutMs || 3000);
    // 5.1.3：AM 的歌名常带「(feat. X)」「- Remastered 2011」这类尾巴，汽水库里是干净版，
    // 拿原名去搜一条都对不上。补「去掉版本尾巴」的查询，多打一枪就能捞回来。
    var bare = String(relayStripVersion(name) || '').trim();
    var queries = [];
    if (artist) queries.push(name + ' ' + artist);
    queries.push(name);
    if (bare && bare !== name) {
      if (artist) queries.push(bare + ' ' + artist);
      queries.push(bare);
    }

    var pool = [], used = 0, netBad = 0;
    for (var qi = 0; qi < queries.length; qi++) {
      if (used && pool.length >= 6) break;        // 第一句已经够挑，别多打一次
      var kw = String(queries[qi] || '').trim();
      if (!kw) continue;
      used++;
      var r = await relayFetch(QS_SEARCH_API + '?keyword=' + encodeURIComponent(kw) +
        '&search_type=music&limit=20&real_offset=0&search_source=qishui', { timeout: tmo, headers: QS_HEADERS });
      if (!r || !r.json) { netBad++; continue; }
      var list = ((r.json.data || {}).list) || [];
      for (var li = 0; li < list.length; li++) {
        var it = list[li] || {};
        if (!it.item_id) continue;
        pool.push({
          id: String(it.item_id),
          title: String(it.title || ''),
          secs: Number(it.duration) || 0,
          artist: String((it.author_info && it.author_info.name) || ''),
        });
      }
    }
    if (!pool.length) { if (!netBad) qsMiss[ck] = Date.now(); return null; }

    // 曲长吻合优先（汽水库里的片段版特别多，不卡时长一定挑错）
    var wantSec = wantMs ? wantMs / 1000 : 0;
    var wantKeys = relayKeys(name);
    var artKeys = artist ? relayKeys(artist) : [];
    var scored = [];
    for (var pi = 0; pi < pool.length; pi++) {
      var c = pool[pi];
      var hit = relayKeyHit(wantKeys, relayKeys(c.title));
      if (!hit) continue;
      var aHit = artKeys.length ? relayKeyHit(artKeys, relayKeys(c.artist)) : '';
      var gap = (wantSec > 0 && c.secs > 0) ? Math.abs(c.secs - wantSec) : 0;
      // 5.1.3：歌名和艺人双中时，12 秒内的差异是重制/现场版，不是另一条录音；
      // 只靠歌名对上的候选才按 3.5 秒死卡（否则片段版会被挑中）。
      // 5.1.4：歌名精确命中时容差给到 6 秒（同一首歌在不同库里标注的时长会差 3~6 秒，
      // 汽水侧《U-Go-Girl (With. 낯선)》188s 对 AM 的 193s 就差 5 秒，卡 3.5 秒会漏词）
      var maxGap = aHit ? 12 : (hit === 'exact' ? 6 : 3.5);
      if (wantSec > 0 && c.secs > 0 && gap > maxGap) continue;
      scored.push({ c: c, hit: hit, aHit: aHit, gap: gap });
    }
    scored.sort(function (a, b) {
      if (!!a.aHit !== !!b.aHit) return a.aHit ? -1 : 1;
      if (a.hit !== b.hit) return a.hit === 'exact' ? -1 : 1;
      return a.gap - b.gap;
    });

    for (var si = 0; si < scored.length && si < 3; si++) {
      var cand = scored[si].c;
      var ref = wantSec > 0 ? wantSec : cand.secs;
      var tr = await relayFetch(QS_TRACK_API + '?track_id=' + encodeURIComponent(cand.id) + '&device_platform=web',
        { timeout: tmo, headers: QS_HEADERS });
      if (!tr || !tr.json) { netBad++; continue; }
      var tj = tr.json;
      var lyr = tj.lyric || {};
      var got = null;
      try { got = qishuiLyric(lyr.content || ''); } catch (eQs) { got = null; }
      if ((!got || !got.lrc) && !(lyr.content && String(lyr.content).length)) {
        // 5.1.3：h5/track 这条对一部分曲目不带词（汽水自家播放器走的是 seo_track），
        // 没词时补一枪 seo_track，同一份内容换个入口就出来了。
        var tr2 = await relayFetch(QS_SEO_API + '?track_id=' + encodeURIComponent(cand.id) + '&device_platform=web',
          { timeout: tmo, headers: QS_HEADERS });
        var t2 = (tr2 && tr2.json) || {};
        var lyr2 = t2.lyric || ((t2.seo_track || {}).lyric) || {};
        if (lyr2 && lyr2.content) { try { got = qishuiLyric(lyr2.content); } catch (eQs2) { got = null; } }
        if (!got && Number(((t2.track || {}).vocal) || 0) === 2) { qsMiss[ck] = Date.now(); return null; }
      }
      if (!got || !got.lrc) continue;
      var meta = lrcMeta(got.lrc);
      if (!meta || meta.count < 3) continue;
      // 片段版：时间轴只铺到一半就没了；拼接版：尾巴超出整曲一大截
      if (ref > 30000 && meta.last < ref * 1000 * 0.75) continue;
      if (ref > 30000 && meta.last > ref * 1000 + 8000) continue;
      return got;
    }
    if (!netBad) qsMiss[ck] = Date.now();
    return null;
  }

  /**
   * 词库第一行常是「歌名 - 歌手」（有的还带英文别名、时间轴落在 2~5 秒），
   * 只靠字面判断容易误伤，这里拿当前曲目的标题/艺人再认一遍：
   * 句首 6 秒内、同时含歌名键和艺人键的一两行，当标题丢掉。lrc 与 yrc 同步裁。
   */
  function relayTrimTitleRows(got, title, artists) {
    if (!got || !got.lrc) return got;
    var tKeys = relayKeys(String(title || ''));
    var aKeys = relayKeys(String((artists && artists[0]) || ''));
    if (!tKeys.length) return got;
    var rows = String(got.lrc).split('\n');
    var yrows = got.yrc ? String(got.yrc).split('\n') : null;
    var drop = 0;
    for (var i = 0; i < rows.length && i < 2; i++) {
      var m = /^\[(\d+):(\d+)(?:[.:](\d+))?\]([\s\S]*)$/.exec(rows[i]);
      if (!m) break;
      var ms = (+m[1] * 60 + +m[2]) * 1000;
      if (ms > 6000) break;
      var bKeys = relayKeys(m[4]).join('\u0001');
      var hasTitle = false, hasArtist = false, k;
      for (k = 0; k < tKeys.length; k++) if (tKeys[k] && bKeys.indexOf(tKeys[k]) >= 0) { hasTitle = true; break; }
      for (k = 0; k < aKeys.length; k++) if (aKeys[k] && bKeys.indexOf(aKeys[k]) >= 0) { hasArtist = true; break; }
      if (hasTitle && (hasArtist || !aKeys.length)) drop = i + 1;
      else break;
    }
    // 接着把紧随其后的「词：/曲：/编曲：」这类制作名单也带走（8 秒内、行首是署名标签）
    var CREDIT_RE = /^(作词|作詞|作曲|编曲|編曲|制作人|製作人|出品|发行|發行|混音|母带|母帶|监制|監製|录音|錄音|和声|和聲|合声|合聲|吉他|贝斯|貝斯|鼓|弦乐|絃樂|统筹|統籌|企划|企劃|词|詞|曲|OP|SP|Lyricist|Composer|Arranger|Producer)[^：:\n]{0,10}[：:]/i;
    for (var c2 = drop; c2 < rows.length && c2 < drop + 12; c2++) {
      var m2 = /^\[(\d+):(\d+)(?:[.:](\d+))?\]([\s\S]*)$/.exec(rows[c2]);
      if (!m2) break;
      if ((+m2[1] * 60 + +m2[2]) * 1000 > 45000) break;
      if (!CREDIT_RE.test(String(m2[4]).trim())) break;
      drop = c2 + 1;
    }
    if (!drop || rows.length - drop < 3) return got;
    var out = { lrc: rows.slice(drop).join('\n') };
    if (yrows && yrows.length === rows.length) out.yrc = yrows.slice(drop).join('\n');
    return out;
  }

  /** 网易 yrc 行格式 `[start,dur](词start,词dur,0)字…`，转成和 TTML 那条一致的两段写法 */
  function neteaseYrcText(yrc) {
    var lines = String(yrc || '').split('\n'), out = [];
    for (var i = 0; i < lines.length; i++) {
      var m = /^\[(\d+),(\d+)\]([\s\S]*)$/.exec(String(lines[i] || '').trim());
      if (!m) continue;
      var body = m[3], cells = '', any = false, re = /\((\d+),(\d+),\d+\)([^()]*)/g, mm;
      while ((mm = re.exec(body))) {
        cells += '(' + mm[1] + ',' + mm[2] + ')' + mm[3];
        if (mm[3].replace(/\s/g, '')) any = true;
      }
      if (!any) continue;                     // 只有括号没有字 = 空行/间奏，不占一行
      out.push('[' + m[1] + ',' + m[2] + ']' + cells);
    }
    return out.join('\n');
  }

  /** 网易云歌词（免登录可读），返回 { lrc, yrc?, translation?, romanization? } */
  async function neteaseLyric(id, timeoutMs) {
    var url = 'https://music.163.com/api/song/lyric?id=' + encodeURIComponent(id) +
      '&lv=-1&kv=-1&tv=-1&yv=-1&ytv=-1&yrv=-1';
    var r = await relayFetch(url, {
      timeout: timeoutMs || 6000,
      headers: NETEASE_HEADERS,
    });
    var body = r.json || null;
    if (!body || Number(body.code) !== 200) return null;
    var lrc = (body.lrc && body.lrc.lyric) || '';
    var yrc = neteaseYrcText((body.yrc && body.yrc.lyric) || '');
    if (!lrc && !yrc) return null;
    if (!lrc && yrc) {
      // 只有逐字没有行级：用逐字的行起点拼一份 lrc，词级那份另附
      lrc = yrc.split('\n').map(function (row) {
        var m = /^\[(\d+),(\d+)\]([\s\S]*)$/.exec(row);
        if (!m) return '';
        var ms = +m[1], text = m[3].replace(/\(\d+,\d+\)/g, '');
        var mm2 = Math.floor(ms / 60000), ss2 = Math.floor((ms % 60000) / 1000), cc2 = Math.floor((ms % 1000) / 10);
        return '[' + (mm2 < 10 ? '0' + mm2 : mm2) + ':' + (ss2 < 10 ? '0' + ss2 : ss2) + '.' + (cc2 < 10 ? '0' + cc2 : cc2) + ']' + text;
      }).filter(Boolean).join('\n');
    }
    var out = { lrc: lrc };
    if (yrc) out.yrc = yrc;
    var tr = (body.tlyric && body.tlyric.lyric) || '';
    if (tr) out.translation = tr;
    var ro = (body.romalrc && body.romalrc.lyric) || '';
    if (ro) out.romanization = ro;
    return out;
  }

  // ---- AMLL TTML 逐字库（3.3.0）-------------------------------------------
  // AMLL（Apple Music-like Lyrics）把 iTunes 那套 TTML 逐字词按各平台歌曲 id
  // 存成静态文件：am-lyrics/<AM id>.ttml、ncm-lyrics/<网易 id>.ttml、
  // qq-lyrics/<QQ mid>.ttml。CDN 直接读，没有接口、不要账号、不要令牌。
  // Apple 自己的歌词接口要账号（未登录一律 404），这条是免登录也能逐字的来源。
  var AMLL_MIRRORS = [
    'https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/',
    'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/',
    'https://fastly.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/',
  ];
  var AMLL_MISS_MS = 30 * 60 * 1000;      // 库里没有 = 30 分钟内不再问
  var AMLL_BAD_MS = 10 * 60 * 1000;       // 镜像连不上 = 10 分钟内跳过它
  var amllMiss = {}, amllBad = {};

  /** 取一条 AMLL 的 TTML 词：命中返回 {lrc, yrc?}，库里没有/拿不到返回 null */
  async function amllTtml(dir, id, timeoutMs) {
    if (!dir || id == null || id === '') return null;
    var key = dir + '/' + String(id);
    if (amllMiss[key] && Date.now() - amllMiss[key] < AMLL_MISS_MS) return null;
    var text = '';
    for (var m = 0; m < AMLL_MIRRORS.length; m++) {
      if (amllBad[m] && Date.now() - amllBad[m] < AMLL_BAD_MS) continue;
      var r = null;
      try {
        r = await relayFetch(AMLL_MIRRORS[m] + dir + '/' + encodeURIComponent(String(id)) + '.ttml', {
          timeout: timeoutMs || 2200,
          headers: { 'Accept': 'application/xml,text/xml,text/plain,*/*' },
        });
      } catch (e) { r = null; }
      var st = r && r.status;
      if (st === 200 && r.text && r.text.indexOf('<tt') >= 0) { text = r.text; break; }
      if (st === 404) { amllMiss[key] = Date.now(); return null; }   // 库里真没有，别换镜像再耗时间
      amllBad[m] = Date.now();                                       // 网络层失败/5xx，这个镜像先歇会儿
    }
    if (!text) return null;
    var parsed = null;
    try { parsed = ttmlLyrics(text); } catch (eP) { parsed = null; }
    if (!parsed || !parsed.lrc) return null;
    return parsed.yrc ? { lrc: parsed.lrc, yrc: parsed.yrc } : { lrc: parsed.lrc };
  }

  // ---- 扩展逐字词库：lrc.red（约 3000 万首）+ AMLL 官方在线 API（4.9.7）----
  // 静态 AMLL 库覆盖面有限，lrc.red 体量大约一个数量级，支持 ISRC 直取与元数据匹配；
  // AMLL 官方在线 API 比静态 CDN 更稳、限流宽松。两者都免 key，作为静态库没命中时的逐字补位。
  var LRCRED_BASE = 'https://lrc.red';
  var LRCRED_MISS_MS = 30 * 60 * 1000;
  var lrcRedMiss = {};
  var AMLL_API_BASE = 'https://api.amll.dev';
  var amllApiBad = 0;

  async function lrcRedFetchTtml(isrc, deadline) {
    var left = deadline - Date.now();
    if (left <= 0) return '';
    if (lrcRedMiss[isrc] && Date.now() - lrcRedMiss[isrc] < LRCRED_MISS_MS) return '';
    var r = await relayFetch(LRCRED_BASE + '/s/' + encodeURIComponent(isrc) + '.ttml', {
      timeout: Math.min(2200, left),
      headers: { 'Accept': 'application/xml,text/xml,*/*', 'User-Agent': 'CodaAM/4.9.9' },
    });
    if (r.status === 200 && r.text && r.text.indexOf('<tt') >= 0) return r.text;
    if (r.status === 404) lrcRedMiss[isrc] = Date.now();
    return '';
  }

  /** lrc.red：先 ISRC 直取 TTML；没有 ISRC（或直取空）再用 match.json 按标题/艺人/时长匹配 */
  /**
   * 5.1.3：lrclib 的 lyricsfile（YAML, version 1.0）解析 —— 这是它的逐字数据，
   * lines[].words[] 每个词带 start_ms。只认这个文件需要的几层，不引 YAML 库。
   */
  function lrclibYamlFile(text) {
    var rows = String(text || '').split(/\r?\n/);
    var unq = function (v) {
      var t = String(v === null || v === undefined ? '' : v).trim();
      if (t.length >= 2 && ((t[0] === "'" && t[t.length - 1] === "'") || (t[0] === '"' && t[t.length - 1] === '"'))) {
        t = t.slice(1, -1);
        if (t.indexOf("''") >= 0) t = t.replace(/''/g, "'");
      }
      return t;
    };
    var lines = [], cur = null, inWords = false;
    for (var i = 0; i < rows.length; i++) {
      var raw = rows[i];
      if (!raw || /^\s*#/.test(raw)) continue;
      var mt = /^(\s*)-\s+text:\s*([\s\S]*)$/.exec(raw);
      if (mt) {
        if (!mt[1].length) { cur = { text: unq(mt[2]), start: 0, end: 0, words: [] }; lines.push(cur); inWords = false; }
        else if (cur) { cur.words.push({ text: unq(mt[2]), start: 0 }); inWords = true; }
        continue;
      }
      if (/^\s*words:\s*$/.test(raw)) { inWords = true; continue; }
      var kw = /^(\s*)(start_ms|end_ms):\s*(-?\d+)/.exec(raw);
      if (kw && cur) {
        var ind = kw[1].length, val = Number(kw[3]) || 0;
        if (inWords && ind >= 4) {
          if (kw[2] === 'start_ms' && cur.words.length) cur.words[cur.words.length - 1].start = val;
        } else if (kw[2] === 'start_ms') cur.start = val;
        else cur.end = val;
      }
    }
    var lrc = [], yrc = [], tagged = 0;
    var stamp = function (ms) {
      var total = Math.floor(Math.max(0, ms) / 1000), mm = Math.floor(total / 60), ss = total % 60, cs = Math.floor((Math.max(0, ms) % 1000) / 10);
      return '[' + (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss + '.' + (cs < 10 ? '0' : '') + cs + ']';
    };
    for (var li = 0; li < lines.length; li++) {
      var ln = lines[li];
      if (!ln.text.replace(/\s/g, '')) continue;
      lrc.push(stamp(ln.start) + ln.text);
      var words = [], wi = 0;
      for (wi = 0; wi < ln.words.length; wi++) if (ln.words[wi].text) words.push(ln.words[wi]);
      var dur = Math.max(600, (ln.end || ln.start) - ln.start);
      // 5.1.4：原来是「整首每一行都得有 ≥2 个词才给逐字」，只要有一行是
      // 「Yeah」这种单词句（或间奏空行）就整首退回行级——U-Go-Girl 78 行就是这么丢的。
      // 现在逐字行有几行算几行，没词的行给一个整行单元，行数始终与 lrc 对齐。
      if (words.length < 2) { yrc.push('[' + ln.start + ',' + dur + '](0,' + dur + ')' + ln.text); continue; }
      var cells = '';
      for (wi = 0; wi < words.length; wi++) {
        var at = Math.max(0, (words[wi].start || ln.start) - ln.start);
        var next = (wi + 1 < words.length) ? Math.max(at, (words[wi + 1].start || 0) - ln.start)
          : Math.max(at + 120, (ln.end || ln.start) - ln.start);
        cells += '(' + at + ',' + Math.max(60, next - at) + ')' + words[wi].text;
      }
      yrc.push('[' + ln.start + ',' + dur + ']' + cells);
      tagged++;
    }
    if (!lrc.length) return null;
    return { lrc: lrc.join('\n'), yrc: (tagged >= 2) ? yrc.join('\n') : '' };
  }

  /** 5.1.3：标准行级 LRC（lrclib 的 syncedLyrics），带增强词标记的也顺手按逐字收 */
  function lrclibParse(text) {
    var rows = String(text || '').split(/\r?\n/);
    var lrc = [], yrc = [], tagged = 0;
    var toMs = function (m, sec) { return Math.round((Number(m) * 60 + parseFloat(String(sec).replace(':', '.'))) * 1000); };
    var stamp = function (ms) {
      var total = Math.floor(ms / 1000), mm = Math.floor(total / 60), ss = total % 60, cs = Math.floor((ms % 1000) / 10);
      return '[' + (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss + '.' + (cs < 10 ? '0' : '') + cs + ']';
    };
    for (var i = 0; i < rows.length; i++) {
      var line = rows[i].trim();
      if (!line) continue;
      var lm = /^\[(\d+):(\d+(?:[.:]\d+)?)\]([\s\S]*)$/.exec(line);
      if (!lm) continue;
      var startMs = toMs(lm[1], lm[2]);
      var body = lm[3] || '';
      var plain = body.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '');
      if (!plain.replace(/\s/g, '')) continue;
      if (lyricTitleLine(startMs, plain)) continue;
      lrc.push(stamp(startMs) + plain);
      var cells = '', words = [], mm2 = null;
      var re = /<(\d+):(\d+(?:[.:]\d+)?)>([^<]*)/g;
      while ((mm2 = re.exec(body))) words.push({ at: toMs(mm2[1], mm2[2]), txt: mm2[3] || '' });
      var lineDur = Math.max(800, Math.round(plain.length * 110));
      if (words.length < 2) { yrc.push('[' + startMs + ',' + lineDur + '](0,' + lineDur + ')' + plain); continue; }
      for (var w = 0; w < words.length; w++) {
        var at = Math.max(0, words[w].at - startMs);
        var next = (w + 1 < words.length) ? Math.max(at, words[w + 1].at - startMs) : at + Math.max(120, Math.round(plain.length * 90));
        if (words[w].txt) cells += '(' + at + ',' + Math.max(60, next - at) + ')' + words[w].txt;
      }
      if (cells) {
        yrc.push('[' + startMs + ',' + Math.max(800, words[words.length - 1].at - startMs) + ']' + cells);
        tagged++;
      }
    }
    if (!lrc.length) return null;
    return { lrc: lrc.join('\n'), yrc: (tagged >= 2) ? yrc.join('\n') : '' };
  }

  /**
   * 5.1.3：lrclib（免费开源、免 key）取词。优先用 lyricsfile 的逐字数据，
   * 没有逐字才退回 syncedLyrics 的行级。先按歌名+艺人+时长精确查，查不到再搜一遍。
   */
  async function lrclibLyric(item, wantMs, deadline) {
    if (lrclibBad && Date.now() - lrclibBad < LRCLIB_BAD_MS) return null;
    var title = String((item && item.title) || '').trim();
    if (!title) return null;
    var artist = (item.artists || []).map(function (a) { return a && a.name; }).filter(Boolean)[0] || '';
    var sec = wantMs ? Math.round(wantMs / 1000) : 0;
    var hdr = { 'Accept': 'application/json' };
    var left = function (cap) { return Math.max(500, Math.min(cap || 2000, deadline - Date.now())); };
    var tKeys = relayKeys(title), artKeys = artist ? relayKeys(artist) : [];

    // 从一批候选里挑「歌名对得上 + 时长对得上」的那条；有逐字的加分，艺人名对上的再加分
    var score = function (list, maxGapNoArtist) {
      var best = null, bestScore = 1e9;
      for (var i = 0; list && i < list.length && i < 12; i++) {
        var c = list[i] || {};
        if (c.instrumental || !(c.lyricsfile || c.syncedLyrics)) continue;
        if (!relayKeyHit(tKeys, relayKeys(c.trackName || ''))) continue;
        var gap = (sec && c.duration) ? Math.abs(Number(c.duration) - sec) : 0;
        var aHit = artKeys.length ? relayKeyHit(artKeys, relayKeys(c.artistName || '')) : '';
        // 艺人写对时容差 15 秒（重制/现场版）；只有歌名对上的收紧到 6 秒，防串歌
        if (sec && c.duration && gap > (aHit ? 15 : (maxGapNoArtist || 6))) continue;
        var sc = gap - (c.lyricsfile && c.hasWordSync ? 2.5 : 0) - (aHit ? 3 : 0);
        if (sc < bestScore) { bestScore = sc; best = c; }
      }
      return best;
    };

    // 第一轮只发一次往返：精确查（快、命中就 30KB）+ 只按歌名搜（lrclib 的艺人写法
    // 常和 AM 不一致，带 artist_name 会一条都搜不到，实测 U-Go-Girl 就是 0 条）
    var asks = [relayFetch(LRCLIB_BASE + '/search?track_name=' + encodeURIComponent(title), { timeout: left(2200), headers: hdr })];
    if (artist && sec) {
      asks.push(relayFetch(LRCLIB_BASE + '/get?track_name=' + encodeURIComponent(title) +
        '&artist_name=' + encodeURIComponent(artist) + '&duration=' + sec, { timeout: left(2200), headers: hdr }));
    }
    var res = await Promise.all(asks.map(function (p) { return p.catch(function () { return null; }); }));
    var bad = 0;
    for (var i = 0; i < res.length; i++) {
      var r0 = res[i];
      if (!r0) { bad++; continue; }
      if (r0.status === 0 || r0.status >= 500) { bad++; continue; }
      if (!r0.json) continue;
      if (Array.isArray(r0.json)) { var b0 = score(r0.json); if (b0) return lrclibRender(b0); }
      else if (!r0.json.instrumental && (r0.json.lyricsfile || r0.json.syncedLyrics)) {
        var one = score([r0.json]) || (relayKeyHit(tKeys, relayKeys(r0.json.trackName || '')) ? r0.json : null);
        if (one) return lrclibRender(one);
      }
    }
    // 第二轮兜底：去掉「(feat. X)」「- Remastered」这类尾巴再搜一次，且放宽时长
    var bare = String(relayStripVersion(title) || '').trim();
    if (bare && bare !== title && deadline - Date.now() > 400) {
      var r2 = await relayFetch(LRCLIB_BASE + '/search?track_name=' + encodeURIComponent(bare),
        { timeout: left(1600), headers: hdr }).catch(function () { return null; });
      if (r2 && r2.status === 0) bad++;
      var b2 = r2 && Array.isArray(r2.json) ? score(r2.json, 10) : null;
      if (b2) return lrclibRender(b2);
    }
    if (bad) lrclibBad = Date.now();
    return null;
  }

  /** lrclib 条目 → { lrc, yrc }：优先 lyricsfile 逐字，没有再退 syncedLyrics 行级 */
  function lrclibRender(pick) {
    if (!pick || pick.instrumental) return null;
    var parsed = null;
    try { if (pick.lyricsfile) parsed = lrclibYamlFile(pick.lyricsfile); } catch (eLf) { parsed = null; }
    if ((!parsed || !parsed.yrc) && pick.syncedLyrics) {
      var lineOnly = null;
      try { lineOnly = lrclibParse(pick.syncedLyrics); } catch (eLs) { lineOnly = null; }
      if (lineOnly && lineOnly.lrc) parsed = (parsed && parsed.lrc) ? { lrc: parsed.lrc, yrc: (lineOnly.yrc || '') } : lineOnly;
    }
    return parsed && parsed.lrc ? parsed : null;
  }

  async function lrcRedLyric(item, wantMs, deadline) {
    var ttl = '';
    var isrc = realIsrc(item && item.isrc);
    if (isrc) ttl = await lrcRedFetchTtml(isrc, deadline);
    if (!ttl && item && item.title && deadline - Date.now() > 0) {
      var q = ['title=' + encodeURIComponent(String(item.title))];
      var art0 = (item.artists || []).map(function (a) { return a && a.name; }).filter(Boolean)[0];
      if (art0) q.push('artist=' + encodeURIComponent(String(art0)));
      if (wantMs) q.push('duration=' + Math.round(wantMs / 1000));
      var m = await relayFetch(LRCRED_BASE + '/match.json?' + q.join('&'), {
        timeout: Math.min(2000, deadline - Date.now()),
        headers: { 'User-Agent': 'CodaAM/4.9.9' },
      });
      var hits = (m && m.json && m.json.hits) || [];
      // 只追前 5 个候选，且每跳都受同一 deadline 约束，绝不拖穿整首歌词预算
      for (var hi = 0; hi < Math.min(hits.length, 5) && !ttl; hi++) {
        if (hits[hi].isrc) ttl = await lrcRedFetchTtml(hits[hi].isrc, deadline);
      }
    }
    if (!ttl) return null;
    var parsed = ttmlLyrics(ttl);
    return parsed && parsed.lrc ? parsed : null;
  }

  /** AMLL 官方在线 API：用 Apple Music id（或 ISRC）直取完整 TTML */
  async function amllApiLyric(item, deadline) {
    if (amllApiBad && Date.now() - amllApiBad < 10 * 60 * 1000) return null;
    var left = deadline - Date.now();
    if (left <= 0) return null;
    var id = keyOf(item);
    var isrc = realIsrc(item && item.isrc);
    var qp = '';
    if (id && /^\d+$/.test(String(id))) qp = 'appleMusicId=' + encodeURIComponent(String(id));
    else if (isrc) qp = 'isrc=' + encodeURIComponent(isrc);
    if (!qp) return null;
    var r = await relayFetch(AMLL_API_BASE + '/v1/lyrics/get?' + qp, {
      timeout: Math.min(2200, left),
      headers: { 'Accept': 'application/json', 'User-Agent': 'CodaAM/4.9.9' },
    });
    var ly = r && r.json && r.json.data && r.json.data.lyrics;
    if (r.status === 200 && ly) {
      var parsed = ttmlLyrics(ly);
      return parsed && parsed.lrc ? parsed : null;
    }
    if (r.status === 0 || r.status >= 500) amllApiBad = Date.now();
    return null;
  }

  /** 扩展逐字来源编排：lrc.red → AMLL 官方 API；逐字优先，行级兜底。共享同一硬截止时间。 */
  async function extraWordLyric(item, wantMs, timeoutMs) {
    var deadline = Date.now() + timeoutMs;
    // 5.1.3：lrc.red / lrclib / AMLL 官方 API 三条并行（原来串行，一条慢就全慢），
    // 谁的逐字先回来用谁的；都只有行级时，按 lrc.red → lrclib → AMLL 的顺序取一条。
    var jobs = [];
    try { jobs.push(lrcRedLyric(item, wantMs, deadline)); } catch (e1) { }
    try { jobs.push(lrclibLyric(item, wantMs, deadline)); } catch (e2) { }
    try { jobs.push(amllApiLyric(item, deadline)); } catch (e3) { }
    var outs = await Promise.all(jobs.map(function (p) { return p && p.catch ? p.catch(function () { return null; }) : null; }));
    var names = ['lrc.red', 'lrclib', 'AMLL API'], line = null;
    for (var i = 0; i < outs.length; i++) {
      var v = outs[i];
      if (v && v.yrc) { v.src = names[i]; return v; }
      if (v && !line) { v.src = names[i]; line = v; }
    }
    return line;
  }

  /**
   * LRC 体检：句数、首句、末句时间（毫秒）。
   * 「字对不上」有两种：词根本是别的歌（时长/句数对不上），词是同一首但时间轴是
   * 另一条录音的（差几秒~十几秒）。两种都靠这几个数识别出来。
   */
  function lrcMeta(text) {
    var rows = String(text || '').split('\n');
    var count = 0, first = -1, last = -1;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var m = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(row);
      if (!m) continue;
      var ms = ((+m[1]) * 60 + (+m[2])) * 1000 + (m[3] ? +((m[3] + '000').slice(0, 3)) : 0);
      var body = row.slice(m[0].length).replace(/\[[^\]]*\]/g, '').trim();
      if (!body) continue;
      // 词曲/制作名单那几行没有演唱时间意义，不算句
      if (/^(作词|作曲|编曲|制作人|制作|出品|发行|混音|母带|监制|录音|和声|吉他|贝斯|鼓|弦乐|统筹|企划|词|曲|OP|SP)[：:]/.test(body)) continue;
      count++;
      if (first < 0) first = ms;
      last = ms;
    }
    return { count: count, first: first, last: last };
  }

  /** 这条词能不能当「正在放的这首」的：空串=能用，否则是拒收原因 */
  function lrcGate(meta, wantMs, loose) {
    if (!meta || !meta.count) return '没句子';
    if (meta.count < 3) return '只有 ' + meta.count + ' 句';
    if (!wantMs) return '';
    // 词的时间轴要铺到接近整首：只到一半 = 截断版或别的歌
    if (meta.last > 0 && meta.last < wantMs * (loose ? 0.3 : 0.45) - 4000) return '时间轴只到 ' + Math.round(meta.last / 1000) + 's/' + Math.round(wantMs / 1000) + 's';
    if (meta.last > wantMs + 30000) return '时间轴超出整首';
    if (wantMs > 60000 && meta.first > wantMs * 0.9) return '首句到结尾才出现';
    return '';
  }

  // 4.9.5：AM 侧「这条曲目没有词」是稳定事实（14 天不会变）。以前每开一次播放页
  // 都要先撞两次 404（锁国区时国区 + 内容区各一发，真机 856ms / 1160ms），
  // 然后再交给跨源找词——等于每首歌白等 1~2 秒。这里按 catalog id 记负缓存。
  var AM_LYR_MISS_KEY = 'am-lyrmiss:' + SESSION_SLOT;
  var AM_LYR_MISS_MS = 14 * 24 * 60 * 60 * 1000;
  var amLyrMiss = null, amLyrMissSavedAt = 0;
  function amLyrMissLoad() {
    if (amLyrMiss) return;
    try { amLyrMiss = JSON.parse(coda.storage.get(AM_LYR_MISS_KEY, '{}')) || {}; }
    catch (e) { amLyrMiss = {}; }
    if (typeof amLyrMiss !== 'object' || !amLyrMiss) amLyrMiss = {};
  }
  function amLyrMissHas(cat) {
    amLyrMissLoad();
    var at = amLyrMiss[String(cat || '')];
    return !!at && Date.now() - at < AM_LYR_MISS_MS;
  }
  function amLyrMissMark(cat) {
    cat = String(cat || '');
    if (!cat) return;
    amLyrMissLoad();
    amLyrMiss[cat] = Date.now();
    if (Date.now() - amLyrMissSavedAt < 3000) return;
    amLyrMissSavedAt = Date.now();
    var keys = Object.keys(amLyrMiss);
    if (keys.length > 1200) {
      // 只留最近的，负缓存不需要无限长（超过 14 天的本来也判过期了）
      keys.sort(function (a, b) { return (amLyrMiss[a] || 0) - (amLyrMiss[b] || 0); });
      for (var i = 0; i < keys.length - 900; i++) delete amLyrMiss[keys[i]];
    }
    try { coda.storage.set(AM_LYR_MISS_KEY, JSON.stringify(amLyrMiss)); } catch (e) { }
  }

  /** Apple 自己的 catalog 词（TTML→LRC）；没词/没权限返回 null，绝不抛给宿主 */
  async function amCatalogLyric(item, id) {
    var sf = await storefront();
    // 资料库曲目（i.xxx）必须换成 catalog id 才能取词：
    // /v1/me/library/songs/{id}/lyrics 是 400 40008「No relationship found matching 'lyrics'」
    var target = catalogIdOf(item);
    if (!target) target = /^i\./.test(id) ? await libraryCatalogId(id) : id;
    if (!target) return null;
    // 4.9.5：这条曲目 AM 侧已经确认没词，直接返回 null 给跨源兜底，别再撞两发 404
    if (amLyrMissHas(target)) return null;
    var lq = { extend: 'ttmlLocalizations' };
    var lang = (item && (item.lang || item.language)) || '';
    if (lang) lq.l = lang;   // 不指定就下发原语言，翻译交给宿主
    // 8 秒拿不到词就交给跨源兜底，别把 20 秒的调用预算全耗在 AM 上
    // 2.4.26：锁国区时先要国区那份词（同一首曲目国区有词才给），国区没有这条再回内容区
    var lyrChain = (detailLockOn() && sf !== CN_SF) ? [CN_SF, sf] : [sf];
    var json = null;
    var gone = 0;
    // 4.9.5：国区和内容区一起问。锁定国区时这两发都在，以前是「国区 404 等 962ms
    // 再问内容区 519ms」，两发加起来 1.4 秒全花在等待上；并发后取先回来的那份，
    // 仍然是国区优先（语义不变：同一首国区有词才给国区那份）。
    var settledChain = await Promise.all(lyrChain.map(function (oneSf) {
      return api('/v1/catalog/' + oneSf + '/songs/' + target + '/lyrics', { query: lq, timeout: 8000 })
        .then(function (v) { return { ok: true, v: v }; })
        .catch(function (e) { return { ok: false, e: e }; });
    }));
    for (var lc = 0; lc < settledChain.length; lc++) {
      var one = settledChain[lc];
      if (one.ok) { json = one.v; gone = 0; break; }
      var eLy = one.e;
      if (Number(eLy && eLy.status) === 404 || /HTTP 404/.test(String((eLy && eLy.message) || ''))) { gone++; continue; }
      // 最后一发也出错、且不是「没词」这种正常结论，才当故障抛出去
      if (lc === settledChain.length - 1) throw eLy;
    }
    var row = (json && json.data && json.data[0]) || null;
    var ttml = (row && row.attributes && row.attributes.ttml) || '';
    var parsed = ttmlLyrics(ttml);
    // 整条链都 404 / 拿到了条目却没词 → 都是「AM 侧没词」，记 14 天
    if (!parsed || !parsed.lrc) {
      if (gone >= lyrChain.length || row) amLyrMissMark(target);
      return null;
    }
    try { lgWarn('歌词：' + String(item && item.title || '') + ' 走 AM（catalog ' + target + (parsed.yrc ? ' · 逐字' : '') + '）'); } catch (e7) { }
    // 有词级时间轴就把 yrc 一起交上去，宿主据此做逐字高亮
    return parsed.yrc ? { lrc: parsed.lrc, yrc: parsed.yrc } : { lrc: parsed.lrc };
  }

  // 4.7.9：宿主一次切歌会连着问两三遍歌词（播放页、控制中心、锁屏各问一次），
  // 每次都是「按本平台找词」整条网络链路。真机日志同一首《失戀陣線聯盟》打了三行
  // 「找词 → 命中」，652ms / 98ms / 115ms——同一份词算了三遍。
  // 两种重复各治一种：同一个 id 的并发调用合成一次（pending），
  // 不同 id 但同一条录音（同曲名同艺人同长度）走指纹二级索引。
  var relayLyricPending = {};
  var relayLyricFpIdx = {};
  // 5.0.0：宿主 getLyrics 入口的在途合并 + 短时缓存。真机同一首歌在 11 秒内被问 41 次
  //（播放页/锁屏/重试各要一份），每次重跑整条链路、重打一条日志。同一 id 的并发调用合成
  // 一次，几秒内的重复调用直接回缓存——歌词在这个窗口内不会变，省链路又省日志。
  var GET_LYRICS_INFLIGHT = {};
  var GET_LYRICS_MEMO = {};
  var GET_LYRICS_OK_MS = 30 * 1000;
  var GET_LYRICS_EMPTY_MS = 10 * 1000;
  function relayLyricFpKey(item) {
    var fp = relayItemFp(item);
    if (!fp) return '';
    var sec = Math.round((Number(item && item.durationMs) || 0) / 1000);
    return fp + '|' + sec;
  }
  function relayLyric(item) {
    var lkey = relayItemKey(item);
    var fpk = relayLyricFpKey(item);
    var slot = lkey || ('#' + fpk);
    if (relayLyricPending[slot]) return relayLyricPending[slot];
    if (fpk) {
      var aliasKey = relayLyricFpIdx[fpk];
      if (aliasKey && aliasKey !== lkey) {
        var alias = relayLyricCache[aliasKey];
        if (alias && Date.now() - alias.at < (alias.value ? RELAY_LYR_OK_MS : RELAY_LYR_MISS_MS)) {
          // 同一条录音换个 id 又来问：把结果搬过来，别再走一遍网络
          if (lkey) {
            if (!relayLyricCache[lkey]) relayLyricCacheCount++;
            relayLyricCache[lkey] = { at: Date.now(), value: alias.value };
          }
          return Promise.resolve(alias.value);
        }
      }
    }
    var pr = relayLyricOnce(item);
    var p = pr.then(function (v) { delete relayLyricPending[slot]; return v; },
      function (e) { delete relayLyricPending[slot]; throw e; });
    relayLyricPending[slot] = p;
    return p;
  }

  /** AM 曲目 → 同一条录音的歌词；找不到返回 null（咪咕没有可用的歌词接口） */
  async function relayLyricOnce(item) {
    var id = keyOf(item);
    // 4.6.8：词缓存的键也得带曲目指纹。聚合模式下别的平台交进来的曲目也是数字 id，
    // 跟 Apple catalog id 撞上就是「A 歌显示 B 歌的歌词」——比没词严重得多。
    var lkey = relayItemKey(item);
    var cached = lkey ? relayLyricCache[lkey] : null;
    if (cached && Date.now() - cached.at < (cached.value ? RELAY_LYR_OK_MS : RELAY_LYR_MISS_MS)) {
      return cached.value;
    }
    // 宿主等 getLyrics 只有 20 秒，整条链路压在 RELAY_LYR_BUDGET_MS 内，
    // 宁可这次没词也别把调用拖到超时（超时一样没词，还白占队列）。
    var started = Date.now();
    var left = function () {
      return Math.max(1500, RELAY_LYR_BUDGET_MS - (Date.now() - started));
    };
    var picked = (id && relayPicked[relayItemKey(item)]) || (id ? relayPicked[id] : null);
    var value = null;
    var tried = 0;
    var why = '';
    var srcNote = '';
    // 正在出声这条录音的时长：词的时间轴必须铺到这首的长度才算对得上
    var wantMs = (picked && picked.ms) || (item && item.durationMs) || 0;
    // 1.3.8：放的是别人的录音（含翻唱）时，词要按这条录音自己的标题/艺人来配，
    // 拿 AM 原曲的标题去搜会搜回原唱的词——段落、时长都对不上，就是「歌词匹配有问题」。
    var lyricItem = item;
    if (picked && picked.title) {
      lyricItem = {
        id: id,
        title: picked.title,
        artists: (picked.artists || []).map(function (n) { return { name: n }; }),
        durationMs: picked.ms || (item && item.durationMs) || 0,
        isrc: '',
        coverOnly: !!picked.coverOnly,
      };
    }
    // 候选按「可信度」排队，而不是「谁先返回就用谁」：
    //   1) 这次真正出声的那条录音（时间轴天然对齐）
    //   2) 按它的标题搜到的同曲候选（时长差 ≤4s 才收，差太多说明是另一条录音）
    // 每条词都过一遍时长/句数体检，不合格就换下一条，宁可没词也不给错词。
    var cands = [], seen = {};
    var pushCand = function (provider, cid, ms, title) {
      if (!provider || !cid) return;
      var k = provider + cid;
      if (seen[k]) return;
      seen[k] = 1;
      cands.push({ provider: provider, id: String(cid), ms: ms || 0, title: title || '' });
    };
    if (picked && (picked.provider === 'netease' || picked.provider === 'qq' || picked.provider === 'kg')) {
      pushCand(picked.provider, picked.id, picked.ms, picked.title);
    }
    try {
      // 网易/QQ/酷狗有可读的歌词接口，咪咕、酷我问了也白问。
      // 2.4.9：noCross 放开——外区英文标题在网易搜不到词，让 relayRanked 用
      // 跨区中文标题（多数时候缓存已热，不额外花时间）再搜一遍；酷狗补上
      // 网易没有版权的华语曲（周杰伦这一类）官方词。
      var ranked = await relayRanked(lyricItem, 1500, Math.min(left(), 2600), ['netease', 'kg'], false);
      for (var k = 0; k < ranked.length && cands.length < 5; k++) {
        var cand = ranked[k].cand;
        if (!cand || (cand.provider !== 'netease' && cand.provider !== 'qq' && cand.provider !== 'kg')) continue;
        pushCand(cand.provider, cand.id, cand.ms, cand.title);
      }
    } catch (eRank) { }
    // 翻唱自己没词、但歌名和原曲是同一串字（同曲不同人）时，原唱的词文本一致，
    // 拿来用比空着好；歌名对不上（翻译版/改编版）就宁可没词，不给错的。
    if (picked && picked.coverOnly && relayTitleKey(picked.title) &&
      relayTitleKey(picked.title) === relayTitleKey(String((item && item.title) || ''))) {
      try {
        var ranked2 = await relayRanked(item, 1200, Math.min(left(), 1800), ['netease', 'kg'], false);
        for (var k2 = 0; k2 < ranked2.length && cands.length < 7; k2++) {
          var c2 = ranked2[k2].cand;
          if (!c2 || (c2.provider !== 'netease' && c2.provider !== 'qq' && c2.provider !== 'kg')) continue;
          pushCand(c2.provider, c2.id, c2.ms, c2.title);
        }
      } catch (e2) { }
    }
    var sameTrack = function (cd) {
      return !!(picked && cd.provider === picked.provider && String(cd.id) === String(picked.id));
    };
    // 3.3.0：逐字优先。一条行级词先攥在手里继续往下找，找到逐字的就换成逐字的；
    // 全都没有逐字，才用最先过体检的那条行级词。
    var lineBest = null;
    var wordOf = async function (cd) {
      // 各平台的逐字通道：网易 yrc 在 neteaseLyric 里一起取；QQ 的 QRC 要解 3DES，
      // 宿主里没现成实现，改从 AMLL 的 qq-lyrics 拿同一版逐字 TTML；酷狗 krc 要解 zlib，同理走 AMLL。
      if (cd.provider === 'qq') {
        var q = await amllTtml('qq-lyrics', cd.id, Math.min(left(), 2200));
        if (q && q.lrc) return q;
        return await qqLyric(cd.id, left());
      }
      if (cd.provider === 'netease') {
        var n = await neteaseLyric(cd.id, left());
        if (n && n.yrc) return n;
        var alt = await amllTtml('ncm-lyrics', cd.id, Math.min(left(), 2000));
        if (alt && alt.lrc) return alt;
        return n;
      }
      // 酷狗：库里没有按酷狗 id 存的词，先用它能给的行级词占位（下面还会继续找逐字的）
      if (cd.provider === 'kg') return await kgLyric(cd.id, left());
      return null;
    };
    for (var ci = 0; ci < cands.length && tried < 5; ci++) {
      var cd = cands[ci];
      var gapMs = (wantMs > 0 && cd.ms > 0) ? Math.abs(wantMs - cd.ms) : 0;
      // 时长差 4 秒以上 = 不是同一条录音：词一定是别的时间轴，直接跳过
      if (!sameTrack(cd) && gapMs > 4000) {
        if (!why) why = '时长差 ' + Math.round(gapMs / 1000) + 's';
        continue;
      }
      if (left() < 1200) break;
      tried++;
      var got = null;
      try { got = await wordOf(cd); } catch (eL) { got = null; }
      if (!got || !got.lrc) {
        if (!why) why = '该条没有词';
        continue;
      }
      var bad = lrcGate(lrcMeta(got.lrc), wantMs, !sameTrack(cd) && gapMs > 1200);
      if (bad) {
        if (!why) why = bad;
        continue;
      }
      var note = relayProviderName(cd.provider) +
        (sameTrack(cd) ? ' 同录音' : (gapMs > 1200 ? ' 时长差 ' + Math.round(gapMs / 1000) + 's' : ' 同曲'));
      if (got.yrc) {
        value = got;
        srcNote = note + ' 逐字';
        break;
      }
      if (!lineBest) lineBest = { got: got, note: note };
    }
    // 3.4.8：汽水词是最后一路逐字补位。它自带搜索，不依赖候选 id；
    // 只在前面几条都没拿到逐字时才问，曲长/时间轴两道关都在 qishuiWordLyric 里。
    if (!value) {
      var qsWord = null;
      try {
        qsWord = await qishuiWordLyric(
          String((lyricItem && lyricItem.title) || ''),
          ((lyricItem && lyricItem.artists) || []).map(function (a) { return (a && a.name) || String(a || ''); }),
          wantMs, Math.min(left(), 3000));
      } catch (eQw) { qsWord = null; }
      if (qsWord && qsWord.lrc) {
        tried++;
        if (qsWord.yrc) { value = qsWord; srcNote = '汽水音乐 逐字'; }
        else if (!lineBest) lineBest = { got: qsWord, note: '汽水音乐 行级' };
      }
    }
    if (!value && lineBest) {
      value = lineBest.got;
      srcNote = lineBest.note + ' 行级';
    }
    // 3.4.8：词库第一行「歌名 - 歌手」当标题裁掉（酷狗六首实测全都有）
    var lyrArtists = ((lyricItem && lyricItem.artists) || []).map(function (a) { return (a && a.name) || String(a || ''); });
    if (value) {
      try { value = relayTrimTitleRows(value, (lyricItem && lyricItem.title) || '', lyrArtists); } catch (eT1) { }
      if (!value || !value.lrc) value = null;
    }
    if (!value && picked && picked.coverOnly && why) {
      try { lgWarn('歌词：' + String(picked.title || '') + ' 的候选词都不合用（' + why + '），这次不出词'); } catch (e99) { }
    }
    try {
      var who = picked ? (relayProviderName(picked.provider) + (picked.coverOnly ? (picked.coverFuzzy ? ' 模糊' : ' 模糊·近似') : '')) : '本平台';
      lgWarn('歌词：' + String((picked && picked.title) || (item && item.title) || '') +
        ' · 按 ' + who + ' 找词 → ' +
        (value ? ('命中（' + tried + ' 次尝试 · ' + srcNote + '）')
          : ('没找到（' + tried + ' 次尝试' + (why ? ' · ' + why : '') + '）')) +
        ' · 用时 ' + (Date.now() - started) + 'ms');
    } catch (e0) { }
    if (lkey) {
      if (relayLyricCacheCount > 300 && !relayLyricCache[lkey]) {
        relayLyricCache = {};
        relayLyricCacheCount = 0;
      }
      if (!relayLyricCache[lkey]) relayLyricCacheCount++;
      relayLyricCache[lkey] = { at: Date.now(), value: value };
    }
    var fpkSet = relayLyricFpKey(item);
    if (fpkSet) {
      relayLyricFpIdx[fpkSet] = lkey || ('#' + fpkSet);
      var fpkCount = 0;
      for (var fpkK in relayLyricFpIdx) {
        if (!Object.prototype.hasOwnProperty.call(relayLyricFpIdx, fpkK)) continue;
        if (++fpkCount > 400) { delete relayLyricFpIdx[fpkK]; }
      }
    }
    return value;
  }

  // ---- 搜索：一次组合请求 + 短缓存（1.5.8） -------------------------------
  // 搜索页是「单曲 / 专辑 / 艺人 / 歌单」四个 tab 各自来问一次，过去每个 tab
  // 都单独打一次 /search，还要各自拉一份资料库索引（专辑索引 1.5 秒），
  // 一次搜索最多 8 个请求；Apple 一被问急就回 429，插件进冷却，宿主收到错误
  // 只会一直挂着骨架屏——用户看到的就是「搜个周杰伦转一分钟」。
  // 改成一次 types=songs,albums,artists,playlists 把四类一起拿回来（实测 0.66 秒，
  // 和单类请求差不多），同一个词 90 秒内四个 tab 共用一份结果。
  var searchCache = {};
  var SEARCH_TTL_MS = 90 * 1000;
  var SEARCH_CACHE_MAX = 60;

  /** 5.6.3：搜索结果落盘。以前只在内存里，装一次包/宿主重启就全丢，
   *  正好撞上限流，搜索页就是干干净净的「没有找到相关结果」。现在留最近 3 份
   *  （歌 40 条、其它各 20 条）在本地，限流期先拿它顶上，7 天内有效。 */
  var SEARCH_CACHE_KEY = 'am:search:v2';
  var searchCacheSavedAt = 0;

  function searchCacheSave() {
    if (typeof setTimeout !== 'function') return;
    if (Date.now() - searchCacheSavedAt < 20000) return;
    searchCacheSavedAt = Date.now();
    setTimeout(function () {
      try {
        var keys = Object.keys(searchCache);
        keys.sort(function (a, b) { return (searchCache[b].at || 0) - (searchCache[a].at || 0); });
        var take = [];
        for (var i = 0; i < keys.length && take.length < 3; i++) {
          var one = searchCache[keys[i]];
          if (!one || !one.blocks) continue;
          take.push({
            k: keys[i], at: one.at || 0, limit: one.limit || 0,
            blocks: {
              songs: (one.blocks.songs || []).slice(0, 40),
              albums: (one.blocks.albums || []).slice(0, 20),
              artists: (one.blocks.artists || []).slice(0, 20),
              playlists: (one.blocks.playlists || []).slice(0, 20),
            },
          });
        }
        if (take.length) coda.storage.set(SEARCH_CACHE_KEY, { at: Date.now(), rows: take });
      } catch (e) { /* 存不下就只留内存，不影响搜索 */ }
    }, 300);
  }

  function searchCacheLoad() {
    try {
      var saved = coda.storage.get(SEARCH_CACHE_KEY, null);
      if (!saved || !saved.rows || !saved.rows.length) return;
      if (Date.now() - (saved.at || 0) > 7 * 24 * 3600 * 1000) return;
      for (var i = 0; i < saved.rows.length; i++) {
        var r = saved.rows[i];
        if (!r || !r.k || !r.blocks) continue;
        searchCache[r.k] = { at: r.at || 0, limit: r.limit || 0, blocks: r.blocks };
      }
    } catch (e) { /* 读不出来就当没有 */ }
  }

  function searchCacheTrim() {
    var keys = Object.keys(searchCache);
    if (keys.length <= SEARCH_CACHE_MAX) return;
    keys.sort(function (a, b) { return (searchCache[a].at || 0) - (searchCache[b].at || 0); });
    for (var i = 0; i < keys.length - SEARCH_CACHE_MAX; i++) delete searchCache[keys[i]];
  }

  function emptySearchBlocks() {
    return { songs: [], albums: [], artists: [], playlists: [] };
  }

  /** 5.6.1：Apple 的 /search 一页最多 50 条，送 limit=100 直接 HTTP 400。
   *  宿主的「单曲 >」整页正好传 limit: 100（SearchView.swift: tab == .songs ? 100 : 50），
   *  以前原样送给接口 → 400 → 这里兜底成空块 → 宿主那页什么都不画 = 整页纯白
   *  （真机日志：「AM 搜索：周杰伦 取数失败，返回空列表（HTTP 400）」，17:29:46 / 17:29:58
   *  两次，正好对上「点进单曲就白」的两张截图）。
   *  现在按 50 一页自己拼：limit<=50 只发一发，>50 按 offset 连发再合并，
   *  任何情况都不会把超限的 limit 交给接口；翻页（offset）同样按 50 切。 */
  var SEARCH_PAGE_MAX = 50;
  var SEARCH_SPAN_MAX = 150;    // 一次最多替宿主拼 150 条（宿主最大只要 100）

  function searchBlocksOf(json) {
    var r = (json && json.results) || {};
    return {
      songs: (r.songs && r.songs.data) || [],
      albums: (r.albums && r.albums.data) || [],
      artists: (r.artists && r.artists.data) || [],
      playlists: (r.playlists && r.playlists.data) || [],
    };
  }

  function searchBlocksEmpty(b) {
    return !(b.songs.length || b.albums.length || b.artists.length || b.playlists.length);
  }

  function searchBlocksMerge(into, one) {
    into.songs = into.songs.concat(one.songs);
    into.albums = into.albums.concat(one.albums);
    into.artists = into.artists.concat(one.artists);
    into.playlists = into.playlists.concat(one.playlists);
  }

  function searchBlocksSlice(blocks, limit) {
    var out = emptySearchBlocks();
    var kinds = ['songs', 'albums', 'artists', 'playlists'];
    for (var i = 0; i < kinds.length; i++) {
      var rows = (blocks && blocks[kinds[i]]) || [];
      out[kinds[i]] = rows.length > limit ? rows.slice(0, limit) : rows.slice();
    }
    return out;
  }

  /** 单页取数（limit 必须 <= SEARCH_PAGE_MAX），90 秒缓存；空结果不缓存，失败不缓存。
   *  5.6.2：缓存改成按「店面 + 关键词 + offset」存，并记住取过的最多条数。
   *  宿主的综合页要 28、单曲 tab 要 50、单曲整页要 100，以前三份各发一次请求；
   *  现在同一 offset 只发最大那次，小 limit 直接从大结果里切 —— 开机那阵子少发一半
   *  请求，也少一半吃 429 的机会。 */
  async function searchPage(sf, kw, limit, offset) {
    var key = sf + '|' + kw + '|' + offset;
    var hit = searchCache[key];
    var now = Date.now();
    if (hit && now - hit.at < SEARCH_TTL_MS && (hit.limit || 0) >= limit) {
      return searchBlocksSlice(hit.blocks, limit);
    }
    // 5.6.3：正在限流冷却里，先等这一轮冷却过去再发（最多等 5 秒）。
    //   Apple 的 429 多数十几秒就散；以前一被本地冷却挡住就立刻交空结果，
    //   宿主那页就成了「没有找到相关结果」—— 豆包反馈的正是这一幕。
    if (paceCold()) {
      var waitMs = Math.min(5000, Math.max(0, throttleUntil - Date.now()));
      if (waitMs > 200) { try { await sleepMs(waitMs + 120); } catch (eW) { } }
    }
    var json = await api('/v1/catalog/' + sf + '/search', {
      coldProbe: true,   // 5.6.2：搜索是用户在等的，允许穿一次限流冷却
      query: {
        term: kw,
        types: 'songs,albums,artists,playlists',
        limit: String(limit),
        offset: String(offset),
      },
    });
    var blocks = searchBlocksOf(json);
    if (!searchBlocksEmpty(blocks)) {
      var keepOld = hit && now - hit.at < SEARCH_TTL_MS && (hit.limit || 0) >= limit;
      if (!keepOld) searchCache[key] = { at: now, limit: limit, blocks: blocks };
      searchCacheTrim();
      try { searchCacheSave(); } catch (eS) { }
    }
    return blocks;
  }

  /** 取同一店面同一关键词的旧结果（限流/断网时先给上次那份，别让整页变白）。
   *  5.6.2：缓存是按 limit 分 key 的（28 的、50 的、100 的各一份）。以前只挑最新那一份，
   *  碰到首屏 28 条刚缓存完就限流，搜索页拿到的就是 28 条甚至更少 —— 真机反馈的
   *  「搜出来的歌太少」。现在把同一关键词的所有旧份按新到旧合并去重，能给多少给多少。 */
  function searchStale(sf, kw) {
    var head = sf + '|' + kw + '|';
    var list = [];
    var keys = Object.keys(searchCache);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(head) !== 0) continue;
      var one = searchCache[keys[i]];
      if (!one || !one.blocks || searchBlocksEmpty(one.blocks)) continue;
      list.push(one);
    }
    if (!list.length) return null;
    list.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    var out = emptySearchBlocks();
    var seen = {};
    var kinds = ['songs', 'albums', 'artists', 'playlists'];
    for (var li = 0; li < list.length; li++) {
      var blocks = list[li].blocks;
      for (var ki = 0; ki < kinds.length; ki++) {
        var kind = kinds[ki];
        var rows = blocks[kind] || [];
        for (var ri = 0; ri < rows.length; ri++) {
          var row = rows[ri];
          var rid = String((row && row.id) || '');
          var rk = kind + ':' + (rid || ('x' + ri + '_' + li));
          if (seen[rk]) continue;
          seen[rk] = 1;
          out[kind].push(row);
        }
      }
    }
    return { at: (list[0] && list[0].at) || 0, blocks: out };
  }

  /** 拿四类结果（已按 limit/offset 切好）；失败给过期缓存或空块，绝不抛给宿主 */
  async function catalogSearchAll(term, limit, offset) {
    // 空词直接回空：接口必回 400，白打一次还会在日志里刷一条失败
    var kw = String(term == null ? '' : term).trim();
    if (!kw) return emptySearchBlocks();
    var sf = await storefront();
    var want = Math.min(Math.max(numOr(limit, 25), 1), SEARCH_SPAN_MAX);
    var skip = Math.max(numOr(offset, 0), 0);
    var out = emptySearchBlocks();
    var got = 0;
    try {
      while (got < want) {
        var take = Math.min(SEARCH_PAGE_MAX, want - got);
        var page = await searchPage(sf, kw, take, skip + got);
        searchBlocksMerge(out, page);
        // 这一页四类全空 = 后面也不会再有，别白打
        if (searchBlocksEmpty(page)) break;
        got += take;
      }
      return out;
    } catch (e) {
      var why = (e && e.message) || '请求失败';
      // 已经有页面到手：把拿到的先给出去，剩下的等下次翻页
      if (!searchBlocksEmpty(out)) {
        try { lgWarn('AM 搜索：' + term + ' 只拿到前 ' + got + ' 条（' + why + '），后面的先不补'); } catch (eP) { }
        return out;
      }
      var stale = null;
      try { stale = searchStale(sf, kw); } catch (eS) { stale = null; }
      if (stale) {
        lgWarn('AM 搜索：' + term + ' 取数失败，先给上次的结果（' + why + '）');
        return stale.blocks;
      }
      // 5.6.3：一条缓存都没有、又确实打不出去，就把错误交给宿主（会显示可重试的错误态）。
      //   别再返回空块——那在宿主的搜索页上就是「没有找到相关结果」，把人骗了。
      lgWarn('AM 搜索：' + term + ' 取数失败，无缓存可顶（' + why + '）');
      throw coda.sources.error('network', 'Apple 搜索暂时不可用：' + why);
    }
  }

  /** 搜索页会逐个 tab 点开；第一次搜索后顺手把三份资料库索引在后台拉好，
   *  后面切 tab 就直接命中缓存，不再各自等一两秒。失败就算了，不影响搜索。 */
  var searchPrewarmAt = 0;
  function prewarmLibraryIndexes() {
    if (Date.now() - searchPrewarmAt < 30 * 1000) return;
    if (typeof setTimeout !== 'function') return;
    searchPrewarmAt = Date.now();
    // 1.6.6：打开歌单只靠这两份（都带缓存、很便宜），先把它们热起来
    setTimeout(function () {
      try {
        Promise.all([
          libPlRows().catch(function () { return null; }),
          favoritePlaylist().catch(function () { return null; }),
        ]).then(function () {}, function () {});
      } catch (e) { /* 预热失败无所谓 */ }
    }, 500);
    // 专辑/艺人索引各要 0.8~1.2 秒，推后到 3 秒，别和用户刚点开的歌单抢带宽
    setTimeout(function () {
      try {
        Promise.all([
          libraryAlbumMap().catch(function () { return null; }),
        ]).then(function () {}, function () {});
      } catch (e) { /* 预热失败无所谓 */ }
    }, 3000);
  }

  /* 1.5.9：分类页日志去重（每个分类只打一次，别把日志刷满） */
  var secLogSeen = {};

  // 1.7.0：先拿住定义对象的句柄，注册后统一挂「本地收藏」兜底
  // 2.4.23：这里原来还有第二份 keyOf（认 data.catalogId / key / shelfId）。
  // 函数声明提升后它把 620 行那份盖掉，剥 a. 前缀、data.libraryId 全成死代码。
  // 已合并回 620 行那一份，这里不再重复定义。

  /* 探索页货架：一分类一行，tier 唯一，宿主才不会把它们并进「编辑精选」 */
  /* 1.5.3：搜索框「开狂暴 / 关狂暴」。默认关＝原来那套「适度」：
   *  ≥3 条的分类才单独成行、零碎并进「更多精选」、最多 12 行、落盘每行最多 12 条。
   *  开了＝全量：每个分类各占一行（哪怕只有 1 条）、不限行数、落盘每行最多 40 条，
   *  重启后回来还是全量那批，探索页一次铺到底。 */
  // 注意：货架裁剪（4000 行附近）会先用到 rageOn()，靠函数提升能调用，
  // 但那时候 var 还是 undefined，所以键值和缓存都判得很松。
  // 1.5.5：关狂暴时再收一档——只留 6 个分类行、每行最多 12 条，不再有「更多精选」那一大坨
  var EXPLORE_SLIM_ROWS = 7;       // 分类行上限（预算通常会先生效；7 行能把 50 个摊平）
  var EXPLORE_SLIM_ITEMS = 6;      // 每行最多 6 条
  var EXPLORE_SLIM_TOTAL = 50;     // 关狂暴时整页歌单总数
  var EXPLORE_SLIM_REC = 6;        // 「推荐歌单」这一行的条数
  var EXPLORE_SLIM_MORE = 5;       // 「更多精选」预留条数
  var HOME_SLIM_PLAYLISTS = 10;    // 推荐页「推荐歌单」关狂暴时的条数（少取少画，首屏更快）
  var rageCache = null;
  function rageKey() { return 'am-rage:' + String(SESSION_SLOT || 'am-session'); }
  function rageOn() {
    if (rageCache === true || rageCache === false) return rageCache;
    var v = null;
    try { v = coda.storage.get(rageKey(), null); } catch (e) { v = null; }
    rageCache = (v === '1' || v === true);
    return rageCache;
  }
  function rageSet(on) {
    rageCache = !!on;
    try { coda.storage.set(rageKey(), on ? '1' : '0'); } catch (e) { }
    // 1.5.9：两种模式的分行结果分开缓存，切开关不再清空重排，直接换那一份
  }
  /** 1.4.4：宿主首屏只认这份静态 shelves，getShelves() 是点进分类之后才会被问一次。
   *  所以分类表要落盘：启动时先把上次的分类当静态货架注册，宿主首屏就分行；
   *  抓回新数据后再原地更新这张表并喊 changed()。 */
  var EXPLORE_ROWS_KEY = 'am-explore-rows';
  var exploreShelfList = [
    { id: 'recommended', title: '推荐歌单', tier: 'recommended' },
  ];
  function exploreCacheLoad() {
    try {
      var v = coda.storage.get(EXPLORE_ROWS_KEY, null);
      // 2.2.6：分行标题是本区的分类名（「港区粤语」「国语流行」…），换区后必须换一套。
      // 落盘里记了写盘时的区服，和现在对不上就当没有。
      var cur0 = '';
      try { cur0 = String(sfNowSync() || ''); } catch (eSf) { cur0 = ''; }
      // 2.3.0：分行标题是「本区分类名」，没记区服的老数据一律当外区残留丢掉——
      // 以前只比对「有 sf 且不一致」的，老版本写下的无 sf 数据会一直留在页面上，
      // 出现国区的「粤语/国语/华语流行」行挂在港区探索页里、点开还全是「暂无歌单」。
      if (v && cur0 && String(v.sf || '') !== cur0) { try { coda.storage.remove(EXPLORE_ROWS_KEY); } catch (eRm) { } return []; }
      var arr = (v && v.rows) || [];
      var out = [];
      var rowCap = rageOn() ? 40 : EXPLORE_SLIM_ROWS;
      for (var i = 0; i < arr.length && out.length < rowCap; i++) {
        var r = arr[i];
        if (!r || !r.id || !r.title) continue;
        out.push({ id: r.id, title: r.title, tier: r.tier || r.id });
      }
      return out;
    } catch (e) { return []; }
  }
  function exploreCacheSave(rows) {
    try {
      var slim = [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === 'recommended') continue;
        slim.push({ id: rows[i].id, title: rows[i].title, tier: rows[i].tier });
      }
      var sfv = '';
      try { sfv = String(sfNowSync() || ''); } catch (eSf) { sfv = ''; }
      coda.storage.set(EXPLORE_ROWS_KEY, { at: Date.now(), sf: sfv, rows: slim });
    } catch (e) { }
  }
  function exploreShelfSync(rows) {
    // 原地替换内容：宿主持有的是这个数组引用，改了它 changed() 才会带上新分类
    exploreShelfList.length = 0;
    for (var i = 0; i < rows.length; i++) {
      exploreShelfList.push({ id: rows[i].id, title: rows[i].title, tier: rows[i].tier });
    }
  }

  var EXPLORE_CAPS = {
    shelves: exploreShelfList,
    async getShelves() {
      return await exploreRows();
    },
    async getSectionItems(shelf, offset, limit) {
      var rawId = typeof shelf === 'string' ? shelf : keyOf(shelf);
      var id = String(rawId || '');
      // 1.5.9：宿主有时把货架 id 原样带前缀传回来（AX 里就是 exploreShelf-熱門播放清單），
      // 以前认不出就掉进「推荐歌单」分支，iPhone 上直接变成整页「加载失败 / 暂不支持」。
      var norm = id.replace(/^exploreShelf-/, '');
      offset = offset || 0;
      limit = limit || 50;
      var slice = function (list) {
        var l = list || [];
        return { items: l.slice(offset, offset + limit), hasMore: offset + limit < l.length };
      };
      if (norm && norm.indexOf('cat-') === 0) {
        // 点进分类页要的是**完整**分类（首页那一行才是裁剪过的 6 条），
        // 否则「查看全部」只看到 6 个、再翻页就空，宿主就画成加载失败。
        // 1.6.0：宿主给首页行和分类页都传 limit=50，只能靠 id 前缀区分——首页行是 cat-N，
        // 点进去是 exploreShelf-cat-N（或翻页 offset>0）。关狂暴时首页行必须回到 6 条，
        // 否则整页从「约 50 个」变成 140 个。
        var drill = /^exploreShelf-/.test(id) || (offset || 0) > 0;
        // 2.3.2：分类行 id 是「cat-序号」，可序号会随后台补进来的货架变化——
        // 宿主手里是上一轮的 cat-2，插件这边重建后 cat-2 可能已经不存在，
        // 于是整行画成「暂无歌单」。这里再按宿主给的标题兜一次底。
        var wantT = '';
        try { wantT = (shelf && typeof shelf === 'object') ? String(shelf.title || '') : ''; } catch (eWT) { wantT = ''; }
        var wantK = titleKey(wantT.replace(/ · 歌[单單]$/, ''));
        var matchByTitle = function (list) {
          if (!wantK) return null;
          for (var mi = 0; mi < list.length; mi++) {
            var mt = titleKey(String((list[mi] && list[mi].title) || '').replace(/ · 歌[单單]$/, ''));
            if (mt && (mt === wantK || mt.indexOf(wantK) === 0 || wantK.indexOf(mt) === 0)) return list[mi];
          }
          return null;
        };
        if (!rageOn() && !drill) {
          var rowsHome = await exploreRows();
          for (var hi = 0; hi < rowsHome.length; hi++) {
            if (rowsHome[hi].id === norm) return slice(rowsHome[hi].items || []);
          }
          var byT = matchByTitle(rowsHome);
          if (byT && (byT.items || []).length) return slice(byT.items);
          var shelvesT1 = await browseShelves().catch(function () { return []; });
          var secT1 = matchByTitle(shelvesT1);
          if (secT1 && (secT1.items || []).length) return slice(secT1.items);
          return { items: [], hasMore: true };
        }
        if (norm === 'cat-more') return slice(await exploreMoreItems());
        var shelves0 = await browseShelves().catch(function () { return []; });
        var idx0 = Number(norm.slice(4));
        if (!(shelves0[idx0] && (shelves0[idx0].items || []).length) && wantK) {
          var secT2 = matchByTitle(shelves0);
          if (secT2 && (secT2.items || []).length) return slice(secT2.items);
        }
        if (shelves0[idx0] && (shelves0[idx0].items || []).length) {
          // 1.5.9：分类页走完整列表（首页那一行仍是裁剪过的），并打一行便于真机核对
          if (!secLogSeen[norm]) {
            secLogSeen[norm] = 1;
            try { lgWarn('AM 分类页：' + (shelves0[idx0].title || norm) + ' ' + shelves0[idx0].items.length + ' 条（完整）'); } catch (eSl) { }
          }
          return slice(shelves0[idx0].items);
        }
        var rows = await exploreRows();
        var hit = null;
        for (var i = 0; i < rows.length; i++) if (rows[i].id === norm) { hit = rows[i]; break; }
        if (hit && hit.items && hit.items.length) return slice(hit.items);
        var flat = await exploreMoreItems();
        return slice(flat);
      }
      if (norm === 'recommended' || norm.indexOf('推荐歌单') === 0 || norm.indexOf('推薦歌單') === 0) {
        var recs0 = await recommendationItems();
        var recPl0 = recs0.filter(function (c) { return c.type === 'playlists'; }).map(playlist);
        if (!recPl0.length) {
          var topPl0 = await catalogTopPlaylists(20).catch(function () { return []; });
          recPl0 = topPl0.map(playlist);
        }
        if (!rageOn()) recPl0 = recPl0.slice(0, EXPLORE_SLIM_REC);
        return slice(recPl0);
      }
      if (norm === 'browse-playlists') return slice(await browsePlaylists());
      if (norm && norm.indexOf('sec-') === 0) {
        var list2 = await browseShelves().catch(function () { return []; });
        var sh = null;
        for (var s2 = 0; s2 < list2.length; s2++) if (list2[s2].id === norm) { sh = list2[s2]; break; }
        if (!sh) {
          var si = Number(norm.slice(4));
          sh = list2[si] || null;
        }
        return slice(sh ? sh.items : []);
      }
      // 剩下的是「按标题当 id」传进来的分类（宿主不同版本行为不一致），按标题找一次
      var normTitle = norm.replace(/^sec-/, '');
      var shelvesT = await browseShelves().catch(function () { return []; });
      for (var st = 0; st < shelvesT.length; st++) {
        // 1.6.0：宿主有时把标题连后缀一起当 id 传回来（「华语流行 · 歌单」），
        // 旧逻辑要求完全相等，对不上就掉进推荐歌单兜底、点进去只剩 4 张。
        var stTitle = String(shelvesT[st].title || '');
        if (!stTitle || !(shelvesT[st].items || []).length) continue;
        if (stTitle === normTitle || normTitle.indexOf(stTitle) === 0 ||
          (stTitle.indexOf(normTitle) === 0 && normTitle.length >= 2)) return slice(shelvesT[st].items);
      }
      var recs = await recommendationItems();
      var recPl = recs.filter(function (c) { return c.type === 'playlists'; }).map(playlist);
      if (!recPl.length) {
        // 1.4.1：账号推荐空（非会员常见）时，这一格用内容区热门歌单榜顶上
        var topPl = await catalogTopPlaylists(20).catch(function () { return []; });
        recPl = topPl.map(playlist);
      }
      // 关狂暴：推荐行只给 6 个，整页 50 个的总预算里它占一份
      if (!rageOn()) recPl = recPl.slice(0, EXPLORE_SLIM_REC);
      return slice(recPl);
    },
  };

  /** 1.4.4：把 browseShelves() 的分类打包成宿主能分行的结构。
   *  ≥3 条的货架各占一行（tier 唯一），零碎的合并进「更多精选」，避免一屏几十行。 */
  // 1.4.5：宿主铺探索页时会一行一行来问（一次 11~14 个），以前每次都把
  // browseShelves + 去重从头算一遍。这里记忆化 60 秒，并且并发共用同一次。
  /* 1.5.9：狂暴/适度两份分行结果各存一份，来回切开关不再重排（以前一换就清空重算）。
   *  另外把「没进分类行」的碎片留成完整一份，供「更多精选」点进去看全部。 */
  var exploreRowsCache = { 0: { at: 0, rows: null }, 1: { at: 0, rows: null } };
  var exploreRowsPending = { 0: null, 1: null };
  var exploreSpill = { 0: [], 1: [] };
  async function exploreRows() {
    var mode = rageOn() ? 1 : 0;
    var slot = exploreRowsCache[mode];
    if (slot && slot.rows && Date.now() - slot.at < 60 * 1000) return slot.rows;
    if (exploreRowsPending[mode]) return await exploreRowsPending[mode];
    exploreRowsPending[mode] = exploreRowsBuild(mode);
    try {
      var rows0 = await exploreRowsPending[mode];
      exploreRowsCache[mode] = { at: Date.now(), rows: rows0 };
      // 1.5.9：另一模式在后台提前排好，切「开/关狂暴」那一下就不用等
      try { setTimeout(function () { explorePrewarm(mode); }, 600); } catch (eP) { }
      return rows0;
    } finally {
      exploreRowsPending[mode] = null;
    }
  }
  function explorePrewarm(mode) {
    var other = mode ? 0 : 1;
    var slot = exploreRowsCache[other];
    if (slot && slot.rows && Date.now() - slot.at < 60 * 1000) return;
    if (exploreRowsPending[other]) return;
    var p = exploreRowsBuild(other);
    exploreRowsPending[other] = p;
    p.then(function (rows) {
      exploreRowsCache[other] = { at: Date.now(), rows: rows };
    }, function () { }).then(function () { exploreRowsPending[other] = null; });
  }
  /** 「更多精选」点进去要完整一份：先拿构建时留的碎片，没有就把所有分类拼起来 */
  async function exploreMoreItems() {
    var mode = rageOn() ? 1 : 0;
    if (!exploreSpill[mode].length) { try { await exploreRows(); } catch (e) { } }
    if (exploreSpill[mode].length) return exploreSpill[mode];
    var shelves = await browseShelves().catch(function () { return []; });
    var out = [];
    var seen = {};
    for (var i = 0; i < shelves.length; i++) {
      var list = shelves[i].items || [];
      for (var j = 0; j < list.length; j++) {
        var it = list[j];
        var k = (it && it.data && (it.data.catalogId || it.data.id)) || (it && it.id) || titleKey((it && it.title) || '');
        if (!k || seen[k]) continue;
        seen[k] = 1;
        out.push(it);
      }
    }
    exploreSpill[mode] = out;
    return out;
  }

  async function exploreRowsBuild(mode) {
    var secs = await browseShelves().catch(function () { return []; });
    var hant = isHantSf(browseSfTag() || sfNowSync());
    var rowTitle = function (s) { return hant ? hantWord(s) : s; };
    var rows = [{ id: 'recommended', title: rowTitle('推荐歌单'), tier: 'recommended' }];
    var seen = {};
    var more = [];
    var used = 0;
    var take = function (list) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        var k = (it && it.data && (it.data.catalogId || it.data.id)) || (it && it.id) ||
          titleKey((it && it.title) || '');
        if (!k || seen[k]) continue;
        seen[k] = 1;
        out.push(it);
      }
      return out;
    };
    var rage = (typeof mode === 'number') ? (mode === 1) : rageOn();
    // 关狂暴按总预算摊：推荐 6 + 分类行 + 更多精选 = 50 个，先给「更多精选」留 5 个位置
    // 1.6.0：先挑出要开行的分类（每行至少 3 条），再按行数把 39 条预算**均分**，
    // 免得出现「有的 6 条、有的 4 条」这种看着别扭的参差。
    var catPools = [];
    for (var i = 0; i < secs.length; i++) {
      var items = take(secs[i].items || []);
      if (!items.length) continue;
      if (rage) {
        // 狂暴：一条也算一行，行数不设上限（宿主要多少给多少，后端就是按 offset 切）
        rows.push({ id: 'cat-' + i, title: secs[i].title || '精选', tier: 'cat-' + i, items: items });
        used++;
      } else if (items.length >= 3 && used < EXPLORE_SLIM_ROWS) {
        catPools.push({ id: 'cat-' + i, title: secs[i].title || '精选', items: items });
        used++;
      } else {
        more = more.concat(items);
      }
    }
    var catUsed = 0;
    if (!rage && catPools.length) {
      var catBudget = EXPLORE_SLIM_TOTAL - EXPLORE_SLIM_REC - (more.length ? EXPLORE_SLIM_MORE : 0);
      var per = Math.floor(catBudget / catPools.length);
      var extra = catBudget - per * catPools.length;
      var wants = [];
      for (var c = 0; c < catPools.length; c++) {
        var want = Math.min(EXPLORE_SLIM_ITEMS, per + (c < extra ? 1 : 0), catPools[c].items.length);
        if (want < 3) want = Math.min(catPools[c].items.length, 3);
        wants.push(want);
      }
      // 有的分类本身就不够 6 条（去重后只剩 4 条），把省下的预算补给还没满的行，凑满 50
      var spare = catBudget - wants.reduce(function (a, b2) { return a + b2; }, 0);
      for (var pass = 0; pass < EXPLORE_SLIM_ITEMS && spare > 0; pass++) {
        var moved = false;
        for (var d = 0; d < catPools.length && spare > 0; d++) {
          if (wants[d] < EXPLORE_SLIM_ITEMS && wants[d] < catPools[d].items.length) { wants[d]++; spare--; moved = true; }
        }
        if (!moved) break;
      }
      for (var e = 0; e < catPools.length; e++) {
        rows.push({ id: catPools[e].id, title: catPools[e].title, tier: catPools[e].id, items: catPools[e].items.slice(0, wants[e]) });
        catUsed += wants[e];
        if (catPools[e].items.length > wants[e]) more = more.concat(catPools[e].items.slice(wants[e]));
      }
    }
    // 碎片收进「更多精选」：条数按剩余预算走，最多 5 条，「50 个左右」不能被这一行破掉
    if (!rage && more.length) {
      var moreCap = Math.min(EXPLORE_SLIM_MORE, EXPLORE_SLIM_TOTAL - EXPLORE_SLIM_REC - catUsed);
      if (moreCap > 0) {
        rows.push({ id: 'cat-more', title: rowTitle('更多精选'), tier: 'cat-more', items: more.slice(0, moreCap) });
      }
    }
    // 1.5.9：留一份完整的碎片，点进「更多精选」能看全部
    exploreSpill[rage ? 1 : 0] = rage ? [] : more.slice();
    return rows;
  }

  var __pluginDef = {
    id: 'applemusic',
    capabilities: {
      'auth@1': {
        async webLogin() {
          // Finish as soon as the AM user-token cookie appears; URL prefixes are
          // a backup for pages that finish without setting a cookie we watch.
          var res = await coda.ui.openWebSession({
            url: HOME,
            title: 'Apple Music 登录',
            finish: {
              cookie: ['media-user-token'],
              urlPrefix: [
                'https://music.apple.com/library',
                'https://music.apple.com/listen',
                'https://music.apple.com/browse',
                'https://music.apple.com/account',
              ],
            },
          });

          if (!res) return null;   // 用户取消了登录，交给宿主处理
          var cookies = res.cookies || [];
          var cookieHeader = cookies.map(function (c) { return c.name + '=' + c.value; }).join('; ');
          var token = tokenFromCookies(cookies) || tokenFromHeader(cookieHeader);

          if (!token) {
            // 走到这里说明登录页没留下 media-user-token：要么没登成功，要么被拦了
            throw coda.sources.error('auth-required', '没有拿到 Apple Music 会话，请重试登录');
          }
          var currentDev = await refreshDevToken();
          var cred = {
            userid: token ? token.slice(0, 40) : 'am-user',
            token: token,
            dev: currentDev,
            cookie: cookieHeader,
          };
          normalizeCred(cred);

          // 取名失败（商务接口全挂）也照样算登录成功，别让一个昵称卡住整次登录
          var profile = { nickname: 'Apple Music' };
          try {
            profile = await getProfile(cred, { skipAvatar: true });
          } catch (e) {
            lgWarn('AM 登录后取资料失败，先用默认名：', e && e.message);
          }
          // 头像/昵称要写进 credentials：宿主把登录返回值里的 credentials 存成账号记录，
          // 之后设置页读的是记录里的 avatar，不会回头再问插件要（别的音源插件都这么做）。
          cred.nickname = profile.nickname;
          cred.avatar = profile.avatarUrl || appleMusicIcon();
          resetCaches();          // 可能是换号登录，先清掉上一个账号的一切
          saveSession(cred);
          // 宿主在添加账号后马上问一次会员，问完就存档不再重问；这里先把探测打出去，
          // 让它问的时候缓存里已经有结论，别在会话刚建好、店面没就绪的那一刻答「未知」
          try { warmMembership(cred); } catch (e) {}
          return { credentials: cred, nickname: cred.nickname, avatarUrl: cred.avatar };
        },

        async restoreSession(cred) {
          resetCaches();
          session = normalizeCred(cred || loadSession());
          if (session && session.dev) devToken = session.dev;
        },

        async refreshSession(credentials) {
          // AM user token lasts months; the dev token is refreshed lazily. When
          // the user token expires, fall back to a fresh web sign-in.
          var renewed = await refreshDevToken();
          var cred = normalizeCred(credentials || {});
          if (renewed && cred.dev !== renewed) {
            return { credentials: { userid: cred.userid || 'am-user', token: cred.token || '', dev: renewed, cookie: cred.cookie || '', nickname: cred.nickname || '', avatar: cred.avatar || '' } };
          }
          return null;
        },

        async logout() {
          // 先按当前账号算出会员缓存的键，再清 session —— 顺序反了就拿不到这个账号的键
          var accKey = membershipKey(session);
          session = null;
          resetCaches();
          try {
            coda.secrets.set(SESSION_SLOT, null);
            coda.net.cookies.clear();
          } catch (e) {}
          // 喜欢登记表、待补表、屏蔽表、歌单收藏标记都是「某个账号」的状态，
          // 不清掉的话换号后新账号会继承旧账号的乐观标记
          try {
              [PENDING_KEY, UNLIKED_KEY, WATCH_KEY, 'am-pl-liked', 'am-pl-pending', 'am-probe', 'am-membership', membershipStorageKey(accKey)].forEach(function (k) {
              coda.storage.remove(k);
            });
          } catch (e) {}
        },

        async getProfile(cred) {
          var c = cred || currentCred();
          // 宿主加载账号资料时顺手把会员结论问出来（不 await），等用户点进设置页时缓存已经有值了
          try { warmMembership(c); } catch (e) {}
          return getProfile(c);
        },

        async validate(cred) {
          try {
            // 用最轻的店面接口探活：有效会话都能过；资料库接口会因订阅档位报 400，容易误判成登录失效
            await api('/v1/me/storefront', { cred: cred });
            return 'valid';
          } catch (e) {
            if (e && e.code === 'unsupported') return 'valid';
            return e && e.code === 'auth-required' ? 'invalid' : 'unknown';
          }
        },

        async getMembership(cred) {
          // 设置页的「查询中…」挂到本方法返回为止。会员状态要走商务门户那套灰区接口
          // （两个 host × 6 秒超时），真机能挂十几秒，设置页就一直「查询中」。
          // 现在：命中缓存用缓存，没缓存立刻答「未知」，后台拿到真值再落缓存。
          var accKey = membershipKey(cred);
          var cached = membershipCache(accKey);
          // 顺序很关键：先看"本次会话真的读到过资料库"这条硬证据，再看缓存。
          // 原来是缓存优先，一次瞬时 40015 落下的「非会员」会把随后读得到的资料库证据压住，
          // 会员号在设置页就一直显示非会员（iPhone 上就是这么被钉住的）。
          if (libraryOkAt && accKey && libraryOkKey === accKey &&
              Date.now() - libraryOkAt < MEMBERSHIP_TTL_MS) {
            if (!cached || cached.v !== true) saveMembership(accKey, true);
            return { name: MEMBER_LABEL, isMember: true };
          }
          if (cached && Date.now() - cached.t < (cached.v ? MEMBERSHIP_TTL_MS : MEMBERSHIP_NEG_TTL_MS)) {
            return { name: cached.v ? MEMBER_LABEL : '非会员', isMember: cached.v };
          }
          // 没有账号键（还没登录）就别探，免得把空结论按到别人头上；
          // 但要在日志里留一条，方便区分「没登录」和「探测失败」这两种「未知」
          if (!accKey) {
            if (!memberKeyWarned) {
              memberKeyWarned = true;
              lgWarn('AM 会员：宿主传来空账号标识，会员状态无法判断（仍会显示未知）');
            }
            return { name: '会员状态未知', isMember: false };
          }
          // 当场等一下，给 6 秒：资料库那一跳是 0.6 秒级（订阅号 200 / 没订阅 40015 都是快回答），
          // 慢的只有灰区那两个 6 秒超时；而答错一次就钉死一屏，宁可多等也不要答未知；
          // 超时就先答「未知」，后台问完再落缓存。宿主只问一次、不会自己重问，
          // 一上来就答「未知」等于永远未知，所以这里要抢那 2 秒。
          // 1.6.6：宿主启动时只问一次会员，这时候离用户点开歌单还有几秒空闲，
          // 顺手把「资料库歌单索引 + 喜爱歌曲列表」这两份后台拉好（都带落盘缓存），
          // 用户第一次点歌单就不用等这两跳。
          if (typeof setTimeout === 'function') {
            setTimeout(function () {
              try {
                libPlRows().catch(function () { return null; });
                favoritePlaylist().catch(function () { return null; });
              } catch (e) { /* 预热失败不影响会员判定 */ }
            }, 1200);
          }
          var probe = membershipProbe(cred);
          probe.then(function (v) {
            if (v !== true && v !== false) return;
            // 同一账号本次会话明明读到过资料库，探测却说不订阅 —— 信资料库，别把假阴性落盘
            if (v === false && libraryOkKey === accKey && Date.now() - libraryOkAt < MEMBERSHIP_TTL_MS) return;
            saveMembership(accKey, v);
          }, function () {});
          var early = await Promise.race([
            probe,
            new Promise(function (r) { setTimeout(function () { r('__pending__'); }, 6000); }),
          ]);
          if (early === true || early === false) {
            return { name: early ? MEMBER_LABEL : '非会员', isMember: early };
          }
          // 上面探测过的那份缓存虽然过期了，结论仍然比「未知」有用：先照旧报，
          // 后台把新结论落进缓存，下次问就是新的。宿主不会自己重问，报「未知」就是永远未知。
          if (cached) return { name: cached.v ? MEMBER_LABEL : '非会员', isMember: cached.v };
          return { name: '会员状态未知', isMember: false };
        },
      },

      'search@1': {
        async searchSongs(keyword, limit, offset) {
          if (await menuHintTake(keyword)) return { items: [], hasMore: false };
          if (localStatsTake(keyword)) return { items: [], hasMore: false };
          if (await regionHintTake(keyword)) return { items: [], hasMore: false };
          if (relayFuzzyTake(keyword)) return { items: [], hasMore: false };
          if (await matchTake(keyword)) return { items: [], hasMore: false };
          if (rageTake(keyword)) return { items: [], hasMore: false };
          if (coverTake(keyword)) return { items: [], hasMore: false };
          if (libSyncTake(keyword)) return { items: [], hasMore: false };
          if (qqTake(keyword)) return { items: [], hasMore: false };
          keyword = regionTakePrefix(keyword);
          // 1.6.0：只写区名（「国区」「/jp」）时这里已经是空词，直接收工，别再发一次空搜索
          if (!String(keyword || '').trim()) return { items: [], hasMore: false };
          var sf = await storefront();
          limit = numOr(limit, 25);
          offset = numOr(offset, 0);
          prewarmLibraryIndexes();
          var rows = (await catalogSearchAll(keyword, limit, offset)).songs;
          // 5.0.4：外区搜索结果同样是当地写法（美区把《那天下雨了》写成 The Day It
          // Rained）。能套上已学国区名的先套（零请求），学不到的丢后台批量补。
          // 5.0.4：搜索结果是最常看到「英文名」的地方（us 搜 Jay Chou 一半是
          // Blue and White Porcelain 这种），而宿主不会为搜索页重跑一次，所以这里
          // 当场按 isrc 补一次国区名（最多 40 条、软预算 520ms，命中缓存就是 0 请求），
          // 补完再把行映射出去。
          try { await zhFillNow(rows, 420); } catch (eZN) { }
          try { zhApplyRowNames(rows); } catch (eZS) { }
          var items = rows.map(song);
          try { zhFillBackfill(zhMissIsrcs(rows)); } catch (eZSB) { }
          // 搜索接口的 songs 不带 relationships（带 include 也不给），专辑和艺人 id 是空的。
          // 用一次 ids 批量补全，跨源匹配（尤其中文平台）能多拿专辑名和真实艺人 id。
          // 4.9.6：先翻艺人记忆（内存 30 分 + 落盘 7 天），命中的直接补、零请求；
          // 只有记忆里没有的 id 才发批量请求。翻页、返回、换关键词搜到同一首歌时，
          // 这一跳整段省掉，搜索从两跳（约 2s）压成一跳（约 1s）。
          artMemoLoadSaved();
          if (!artMemoAt || Date.now() - artMemoAt > ARMEMO_TTL_MS) { artMemo = {}; artMemoAt = Date.now(); }
          var ids = [];
          for (var fi = 0; fi < items.length; fi++) {
            var xm = items[fi];
            var hasIdNow = xm.artists && xm.artists.length && catalogArtistId(xm.artists[0].id);
            if (hasIdNow) continue;
            var memArt = artMemo[String(xm.id)];
            if (memArt && memArt.length && catalogArtistId(memArt[0].id)) {
              xm.artists = artKeepHan(xm.artists, memArt);
            } else if (ids.indexOf(xm.id) < 0) {
              ids.push(xm.id);
            }
          }
          ids = ids.slice(0, 25);
          if (ids.length) {
            try {
              var fill = await api('/v1/catalog/' + sf + '/songs', {
                quiet: true,
                // 5.5.0：搜索结果的曲目也带上 albums 关系，宿主那边点封面/专辑名要能进专辑页
                query: { ids: ids.join(','), include: 'artists,albums' },
              });
              var byId = {};
              // 3.0.0：补回来的艺人关系同时写进艺人记忆。以前这一步只用于本次结果，
              // 紧接着 hydrateArtistIds 又为同一批 id 再发一次一模一样的 ids 请求——搜索白多一跳。
              dataList(fill).forEach(function (r) {
                var one = song(r);
                byId[String(r.id)] = one;
                if (one && one.artists && one.artists.length && catalogArtistId(one.artists[0].id)) {
                  artMemo[String(r.id)] = one.artists;
                }
              });
              items = items.map(function (x) {
                var f = byId[x.id];
                if (!f) return x;
                return {
                  id: x.id,
                  title: x.title,                       // 标题用搜索结果（本地化更准）
                  artists: f.artists.length ? f.artists : x.artists,
                  album: f.album || x.album,
                  durationMs: f.durationMs || x.durationMs,
                  isrc: f.isrc || x.isrc,
                  coverUrl: f.coverUrl || x.coverUrl,
                  data: x.data,
                };
              });
            } catch (e) { /* 补不上就按搜索给的用 */ }
          }
          return { items: await hydrateArtistIds(items), hasMore: rows.length >= limit };
        },

        async searchAlbums(keyword, limit, offset) {
          var e0 = searchEntry(keyword, limit, offset);
          if (!e0) return { items: [], hasMore: false };
          keyword = e0.keyword; limit = e0.limit; offset = e0.offset;
          prewarmLibraryIndexes();
          var rows = (await catalogSearchAll(keyword, limit, offset)).albums;
          var items = rows.map(album);
          // 原版搜索结果会标「已加入资料库」，点开专辑页也不会再问一遍
          try {
            var lib = await libraryAlbumMap();
            for (var i = 0; i < items.length; i++) {
              var c = catIdOfAny(items[i], items[i].id);
              if (c && lib.byCat[c]) {
                items[i].isLiked = true;
                items[i].data = items[i].data || {};
                items[i].data.libraryId = lib.byCat[c];
              }
            }
          } catch (e) { /* 索引拿不到就当没收藏 */ }
          return { items: items, hasMore: rows.length >= limit };
        },

        async searchArtists(keyword, limit, offset) {
          var e0 = searchEntry(keyword, limit, offset);
          if (!e0) return { items: [], hasMore: false };
          keyword = e0.keyword; limit = e0.limit; offset = e0.offset;
          prewarmLibraryIndexes();
          var rows = (await catalogSearchAll(keyword, limit, offset)).artists;
          var items = rows.map(artist);
          // 5.6.1：把目录 id 也放进 data —— 宿主 ArtistSummary 自己带 id，
          // 但个别跳转路径（综合搜索合并、从别的页带过来的卡片）只认 data.catalogId，
          // 顺手填上不吃亏；同时保证 id 一定是纯数字目录 id，别让宿主拿名字 id 去撞目录。
          for (var ai = 0; ai < items.length; ai++) {
            var raw = catalogArtistId(items[ai].id);
            if (raw) {
              items[ai].data = items[ai].data || {};
              items[ai].data.catalogId = raw;
            }
          }
          try {
            if (!items.length) lgWarn('AM 搜索：' + keyword + ' 的歌手是 0 条（' + (offset ? '翻页 offset=' + offset : '第一页') + '）');
          } catch (eLA) { }
          return { items: items, hasMore: rows.length >= limit };
        },

        async searchPlaylists(keyword, limit, offset) {
          var e0 = searchEntry(keyword, limit, offset);
          if (!e0) return { items: [], hasMore: false };
          keyword = e0.keyword; limit = e0.limit; offset = e0.offset;
          prewarmLibraryIndexes();
          var rows = (await catalogSearchAll(keyword, limit, offset)).playlists;
          var items = rows.map(playlist);
          try {
            var pidx = await libraryPlaylistIndex();
            for (var k = 0; k < items.length; k++) items[k].isLiked = playlistLiked(items[k], pidx);
          } catch (e) { }
          return { items: items, hasMore: rows.length >= limit };
        },

        async suggestions(keyword, limit) {
          // The endpoint rejects a missing/empty term with HTTP 400.
          if (!keyword) return [];
          // 指令联想（菜单 / 换区 / 区名 / /jp 这类）不发网络，本地立刻回。
          // 只影响「联想词」这一行，搜索请求照常发；联想算挂了也不能拖累搜索。
          var cmdHits = null;
          try { cmdHits = commandSuggestTerms(keyword, limit); } catch (eCmd) { cmdHits = null; }
          if (cmdHits && cmdHits.length) return cmdHits;
          // 原版联想是边打边出的：同一个词 60 秒内只问一次，连打不会把接口打爆
          // 2.2.6：键里带上区服，换区后不会拿港区的联想词当国区的
          var now = Date.now();
          var sfHint = '';
          try { sfHint = String(sfNowSync() || ''); } catch (eSf0) { sfHint = ''; }
          var hintKey = (sfHint ? sfHint + '|' : '') + String(keyword);
          var hit = suggestCache[hintKey];
          if (hit && now - hit.at < 60 * 1000) return hit.terms.slice(0, limit || 10);
          var sf = await storefront();
          try { sfHint = String(sf || sfHint); } catch (eSf1) { }
          hintKey = (sfHint ? sfHint + '|' : '') + String(keyword);
          // 3.0.0：联想词走后台车道。边打边出时一次真搜索前面往往排着三四个联想词请求，
          // 每条还要隔 90ms 才发——用户看到的「搜索慢」有一截是替联想词排队。现在只有
          // 前台空着才发联想，真搜索永远优先。
          var json = await api('/v1/catalog/' + sf + '/search/hints', { query: { term: keyword }, back: 'hint' });
          var terms = (json.results && json.results.terms) || [];
          suggestCache[hintKey] = { at: now, terms: terms };
          var keys = Object.keys(suggestCache);
          if (keys.length > 120) {
            keys.sort(function (a, b) { return (suggestCache[a].at || 0) - (suggestCache[b].at || 0); });
            for (var i = 0; i < keys.length - 120; i++) delete suggestCache[keys[i]];
          }
          return terms.slice(0, limit || 10);
        },
      },

      'songs@1': {
        /** 批量取曲目详情；目录歌曲走 ids 批量，资料库歌曲（i.xxx）逐条 */
        async getSongs(songs) {
          var list = songs || [];
          var ids = [];
          var libIds = [];
          for (var i = 0; i < list.length; i++) {
            var id = keyOf(list[i]);
            if (!id || ids.indexOf(id) >= 0 || libIds.indexOf(id) >= 0) continue;
            if (/^\d+$/.test(id)) ids.push(id);
            else if (/^i\./.test(id)) libIds.push(id);   // 资料库歌曲不在目录接口里
          }
          var byId = {};
          var now = Date.now();
          if (now - songCacheAt > SONG_TTL_MS || Object.keys(songCache).length > 800) {
            songCache = {};
            songCacheAt = now;
          }
          var pending = [];
          for (var c = 0; c < list.length; c++) {
            var wantId = keyOf(list[c]);
            if (wantId && songCache[wantId]) byId[wantId] = songCache[wantId];
            else if (wantId) pending.push(wantId);
          }
          ids = ids.filter(function (x) { return pending.indexOf(x) >= 0; });
          libIds = libIds.filter(function (x) { return pending.indexOf(x) >= 0; });
          var batchFailLogged = false;
          if (ids.length) {
            var sf = await storefront();
            // 2.4.26：详情锁国区后，曲目 id 可能来自国区（认亲过的歌单/专辑），
            // 用内容区问会整批 404。按「内容区 → 国区 → 美区」阶梯补齐，
            // 前面几跳失败不吵日志，只有最后一跳还失败才报。
            var sfChain = detailLockOn() ? [sf, CN_SF, 'us'] : [sf];
            var sfSeen = {};
            sfChain = sfChain.filter(function (x) { if (!x || sfSeen[x]) return false; sfSeen[x] = 1; return true; });
            for (var k = 0; k < ids.length; k += 100) {
              var wantIds = ids.slice(k, k + 100);
              for (var sc = 0; sc < sfChain.length && wantIds.length; sc++) {
                var lastHop = sc === sfChain.length - 1;
                try {
                  // 这个接口不接受 limit，带上会直接 400（40004 参数不合法）
                  var json;
                  try {
                    json = await api('/v1/catalog/' + sfChain[sc] + '/songs', {
                      quiet: true,
                      // 5.5.0：队列刷新这一发也带 albums，播放页点封面/专辑名才有 id 可跳
                      query: { ids: wantIds.join(','), include: 'artists,albums', extend: 'audioTraits' },
                    });
                  } catch (eInc) {
                    if (!lastHop) throw eInc;   // 还有下一跳，留给下一跳换关系重试
                    // 万一这个网关也拒 include，退回不带关系的一次，别让整批曲目取不到
                    json = await api('/v1/catalog/' + sfChain[sc] + '/songs', {
                      query: { ids: wantIds.join(','), extend: 'audioTraits' },
                    });
                  }
                  var gotIds = {};
                  dataList(json).forEach(function (row) {
                    var one = song(row);
                    byId[one.id] = one;
                    gotIds[one.id] = 1;
                  });
                  wantIds = wantIds.filter(function (x) { return !gotIds[x]; });
                } catch (e) {
                  // 一批失败不影响其它批；只报最后一次，别把日志刷满
                  if (lastHop && !batchFailLogged) {
                    batchFailLogged = true;
                    lgWarn('AM songs batch failed:', e && e.code, e && e.message);
                  }
                }
              }
            }
          }
          // 资料库歌曲只能逐条取，同样分批并发
          for (var j = 0; j < libIds.length; j += PARALLEL) {
            await Promise.all(libIds.slice(j, j + PARALLEL).map(async function (lid) {
              try {
                var one2 = await api('/v1/me/library/songs/' + lid);
                var row2 = dataList(one2)[0];
                if (row2) {
                  var two = song(row2);
                  byId[two.id] = two;
                }
              } catch (e) { /* 取不到就跳过 */ }
            }));
          }
          for (var key in byId) {
            if (Object.prototype.hasOwnProperty.call(byId, key)) songCache[key] = byId[key];
          }
          // 按调用方给的顺序回填，宿主按位置更新队列时不会错位
          var out = [];
          for (var n = 0; n < list.length; n++) {
            var want = keyOf(list[n]);
            if (byId[want]) {
              out.push(byId[want]);
              delete byId[want];
            }
          }
          // 资料库曲目（i.xxx）在这个端点拿不到 artists 关系，播放页的歌手名
          // 就是靠这里补 id 才能点进艺人页
          return await hydrateArtistIds(out);
        },
      },

      // 2.6.0：播放端不再做任何跨源匹配。
      // 以前这里自己去网易/咪咕/QQ/酷我/酷狗搜同曲、再按映匣的通道取流，
      // 结果是宿主把第三方地址当成「Apple Music」这一路（日志里 source=official），
      // 播放页和「音源优选」就出现两条 Apple Music 互抢——和装了映匣插件时完全一样的两套结果。
      // 现在这里只回 no-stream，交回宿主继续问别的音源（映匣就负责匹配与取流）。
      'playback.audio@1': {
        namesOwnTiers: false,
        // 4.8.3：这一条是关键。不声明 foreignSongs，宿主会把我们当成「AM 这一路」——
        // 拿到别的平台的曲目（比如汽水的《老街》）先让我们在自己的曲库里找一遍，
        // 找不到就直接判「没有找到同一首歌」，getAudioSource 压根没被调用（真机日志里
        // 就是 applemusic failed at 0.0s、插件一行日志都没有）。声明之后宿主把别的平台的
        // 曲目原样交进来（曲名/艺人/时长），我们才有机会去认同一条录音、给地址。
        foreignSongs: true,
        // 3.5.0 起：内置源搜词/取流链路本来就长，默认时限不够，放到 30 秒
        timeoutMs: 30000,
        // 5.0.2：同一首歌宿主会并行问两路——「平台官方取流」那路和「音源候选」那路，
        // 对插件自己的曲目它们都落回这里，于是整条内置源链路被跑两遍：请求翻倍、
        // 两路还能搜出不同的候选数（真机日志里 462 / 477 条并存），失败提示就成了
        // 两条内容几乎相同的行。这里按「曲目 + 音质」合并：只跑一次，两路共用同一份结果
        // （失败也共用同一个错误对象，提示里两行字一模一样）。
        async getAudioSource(item, quality) {
          var askKey = '';
          try { askKey = relayItemKey(item) + '#' + String(quality || ''); } catch (eAK) { askKey = ''; }
          if (!askKey) return this.getAudioSourceRaw(item, quality);
          var memo = RELAY_ASK_MEMO[askKey];
          if (memo && Date.now() - memo.at < (memo.err ? RELAY_ASK_ERR_MS : RELAY_ASK_OK_MS)) {
            // 宿主对同一首歌会问两路，两路的失败原因会被拼成两条提示。
            // 第二路直接说「刚查过」，用户看到的就不再是同一句话重复两遍。
            if (memo.err) throw coda.sources.error('no-stream', '同一条录音刚查过，结论同上');
            return cloneJson(memo.hit);
          }
          if (RELAY_ASK_INFLIGHT[askKey]) {
            // 第二路（宿主对同一首歌会并行问「官方取流」和「音源候选」两路）搭第一路的车。
            // 失败时给一句短话，免得提示里同一句长文重复两遍。
            return RELAY_ASK_INFLIGHT[askKey].catch(function () {
              throw coda.sources.error('no-stream', '同一首歌只查了一次，结论见下一行');
            });
          }
          var self = this;
          var p = Promise.resolve().then(function () { return self.getAudioSourceRaw(item, quality); }).then(function (hit) {
            delete RELAY_ASK_INFLIGHT[askKey];
            try { RELAY_ASK_MEMO[askKey] = { at: Date.now(), hit: hit }; } catch (eM1) { }
            return cloneJson(hit);
          }, function (err) {
            delete RELAY_ASK_INFLIGHT[askKey];
            try { RELAY_ASK_MEMO[askKey] = { at: Date.now(), err: err }; } catch (eM2) { }
            throw err;
          });
          RELAY_ASK_INFLIGHT[askKey] = p;
          return p;
        },

        async getAudioSourceRaw(item, quality) {
          var tGS = Date.now();
          // 4.8.3：外来曲目的形状是 {source, title, artists:[字符串], album, durationMs, songId}，
          // 认歌这套要的是 {platform, title, artists:[{name}], durationMs, id}，先换成内部那份。
          try {
            if (item && item.source && !item.platform) {
              var fIn = item.artists || [], fArtists = [];
              for (var fa = 0; fa < fIn.length; fa++) {
                var fOne = fIn[fa];
                if (typeof fOne === 'string') fArtists.push({ name: fOne });
                else if (fOne && fOne.name) fArtists.push(fOne);
              }
              item = {
                id: (item.songId === undefined || item.songId === null) ? item.id : item.songId,
                platform: String(item.source),
                title: item.title || '',
                artists: fArtists,
                album: item.album || '',
                durationMs: item.durationMs || 0
              };
            }
          } catch (eForeign) { }
          // 4.7.4：真机上有两首在这一步整段抛出——日志里连「relay 用时」那行都没有，
          // 宿主只看到一句「没有找到同一首歌」，是候选 0 还是通道全挂完全看不出来。
          // 兜住：记一行原因，照常走「没找到」的流程，诊断信息不再丢。
          // 4.8.0：再加上「跑不完也得说话」。真机日志里有一类失败是宿主只给这一路 1 秒，
          // 到点就把调用收走——我们的搜索/取流都还没回来，于是整轮零日志，
          // 事后只能看到「applemusic failed at 1.0s: 没有找到同一首歌」。
          // 现在 900ms 先报一句「卡在哪一步」，被掐也能看出断点。
          // 4.8.2：真机上《老街》整轮只看到宿主的「failed at 0.0s」，插件这边一行都没有——
          // 到底是没被问到，还是被问到但秒回绝，事后完全分不出来。别人平台的曲目进门就留一句
          // （同一首 60 秒一行），下次日志一眼能分开。
          try {
            var pfIn0 = String((item && item.platform) || '');
            if (pfIn0 && pfIn0 !== 'applemusic') {
              logOnce('ask:' + (relayItemKey(item) || pfIn0),
                'relay: 宿主把这条交给插件了《' + String((item && item.title) || '') + '》（' + pfIn0 +
                ' · ' + String(quality || '') + ' 档 · id ' + String((item && item.id) || '') + '）', 60 * 1000);
            }
          } catch (eAsk) { }
          var __req0 = relayReqN;
          var __wd = null;
          try {
            __wd = setTimeout(function () {
              try {
                logOnce('slow:' + (relayItemKey(item) || ''),
                  'relay: 跑了 900ms 还没给地址（卡在' + (relayStage || '准备') + ' · 候选 ' + relayCandN +
                  ' · 本轮请求 ' + (relayReqN - __req0) + ' 个）《' + String((item && item.title) || '') + '》',
                  60 * 1000);
              } catch (eWd) { }
            }, 900);
          } catch (eWd0) { }
          var hit = null;
          try {
            hit = await relayResolve(item, quality);
          } catch (eRS) {
            try { lgWarn('relay: 取流这段抛了异常（' + ((eRS && eRS.message) || eRS) + '），按没找到继续'); } catch (eRSL) { }
            hit = null;
          } finally {
            try { if (__wd) clearTimeout(__wd); } catch (eWdc) { }
          }
          relayRushMark(!!hit, Date.now() - tGS, tGS);   // 4.7.3：记这一首顺不顺，给降档判断用
          if (hit) return hit;
          var note = relayMissNote();
          // 3.4.6：候选 0 且全是「同名别人的版本」时，别再说得像是苹果那边锁了——
          // 这句会原样出现在宿主的失败提示里，说清楚才能让人知道该开「模糊」还是换源。
          // 4.7.8：网络全崩和「确实没有这条」对着用户说成同一句话，只会让人反复重试同一个死局；
          // 前者要明说是一时的，这句会原样出现在宿主提示里。
          var why = relayLastNetDead
            ? '这轮各家的搜索全都没连上（网络不稳），过一会儿再试'
            : relayExactMiss
              // 5.0.2：这句会原样出现在宿主失败提示里。以前带「462 条 / 477 条」这种
              // 每次都不一样的数字，宿主没法把两路并成一行，看着就是重复提示。
              ? ('内置源里只搜到同名录音，署名或时长都对不上原唱（多半是别人的版本）')
              : 'Apple Music 曲目受 FairPlay 保护，内置源也没找到同一条录音';
          throw coda.sources.error('no-stream', why + (note ? ('（' + note + '）') : ''));
        },
        async qualityOptions(item) {
          // 宿主从 1.5.1 起按档位列表出「音质」菜单；AM 的档位就在 catalog 的
          // audioTraits 里（lossless / hi-res-lossless / dolby-atmos），列表接口
          // 不带，得单条问一次，按 10 分钟缓存，别为每次长按多发请求。
          var id = keyOf(item) || '';
          var cat = /^\d+$/.test(id) ? id : ((item && item.data && item.data.catalogId) || '');
          var traits = cat ? await audioTraitsOf(cat) : null;
          return qualityTiers(traits);
        },
      },

      'lyrics@1': {
        /** 逐行歌词；国区/未订阅/该曲没词都会 404，直接返回空对象让宿主换源，不报错 */
        async getLyrics(item) {
          var id = keyOf(item);
          if (!id) return {};
          // 5.0.0：同一首歌的并发问询合成一次（在途），几秒内的重复问询直接回缓存，
          // 不再重跑整条找词链路、重复打日志。
          var memo = GET_LYRICS_MEMO[id];
          if (memo && Date.now() - memo.at < (memo.value ? GET_LYRICS_OK_MS : GET_LYRICS_EMPTY_MS)) return memo.value;
          if (GET_LYRICS_INFLIGHT[id]) return GET_LYRICS_INFLIGHT[id];
          var self = this;
          var p = Promise.resolve().then(function () { return self._getLyricsRaw(item); }).then(function (v) {
            delete GET_LYRICS_INFLIGHT[id];
            GET_LYRICS_MEMO[id] = { at: Date.now(), value: v };
            return v;
          }, function (e) { delete GET_LYRICS_INFLIGHT[id]; throw e; });
          GET_LYRICS_INFLIGHT[id] = p;
          return p;
        },
        async _getLyricsRaw(item) {
          var id = keyOf(item);
          if (!id) return {};
          // 1.3.8：这首的音是从别的平台接来的（可能还是翻唱），词就必须跟那条录音走。
          // 先拿跨源词，AM 的 catalog 词只在跨源没词时兜底 —— 否则会出现
          // 「放的是翻唱、词是原唱」这种对不上的情况。
          var pickedNow = (id && relayPicked[relayItemKey(item)]) || (id ? relayPicked[id] : null);
          if (pickedNow) {
            try {
              var fromPick = await relayLyric(item);
              if (fromPick) {
                try { lgWarn('歌词：' + String(item && item.title || '') + ' 用接力源的词（' + relayProviderName(pickedNow.provider) + relayCoverLabel(pickedNow) + '）'); } catch (e1) { }
                return fromPick;
              }
            } catch (e2) { }
          }
          // 放的是「模糊」接来的同曲他人录音、歌名已经不是同一串字时，AM 这首的词是
          // 另一版（段落、语言都可能不同），宁可这次没词，也别给一版对不上的。
          var skipAmLyr = false;
          try {
            if (pickedNow && pickedNow.coverOnly) {
              var pkL = relayTitleKey(String(pickedNow.title || ''));
              var akL = relayTitleKey(String((item && item.title) || ''));
              if (pkL && akL && pkL !== akL) skipAmLyr = true;
            }
          } catch (eSkip) { }
          // 3.3.0：先问 AMLL 的 am-lyrics（Apple 那份 TTML 的社区存档，免登录、带逐字）。
          // 库里没有这条，再去问 Apple 自己的接口（要登录，未登录必然 404）。
          // 4.9.5：这一发原来是硬等（预算 2400ms），库里没这条时整首歌就卡在这儿；
          // 现在只等 1.4 秒，等不到就先把另外两条路跑起来的结果交上去，
          // 它要是晚一点带回了逐字，下面在交行级词之前还会再认一次。
          var AMLL_GRACE_MS = 1400;
          var catForLyr = '';
          try {
            catForLyr = catalogIdOf(item) || (/^i\./.test(id) ? await libraryCatalogId(id) : id);
          } catch (eCat) { catForLyr = ''; }
          var amllLate = null;
          var pAmll = null;
          if (!skipAmLyr && catForLyr && /^\d+$/.test(String(catForLyr))) {
            pAmll = amllTtml('am-lyrics', catForLyr, 2400).catch(function () { return null; });
            pAmll.then(function (v) { if (v) amllLate = v; }, function () { });
            var amllHit = await raceMs(pAmll, AMLL_GRACE_MS, null);
            if (amllHit) {
              try { lgWarn('歌词：' + String(item && item.title || '') + ' 用逐字词库（am-lyrics ' + catForLyr + (amllHit.yrc ? ' · 逐字' : ' · 行级') + '）'); } catch (eAL) { }
              return amllHit;
            }
          }
          // 3.3.1：本平台自己播的歌，也要先问免登录的逐字源（网易 yrc、词库的网易/QQ 号），
          // 不能因为 Apple 登录了、给得出「行级」词就当场定案 —— 那样永远拿不到逐字。
          // 行级词先记着：Apple 那边要是有逐字（TTML 带词级时间）就换 Apple 的。
          var lineBest = null;
          // 4.9.5：两条词源一起发。以前是「先问免费逐字源，再问本平台」串行，
          // 真机《All I Want for Christmas Is You》第一遍 2079ms，其中 581ms 是免费源、
          // 962+519ms 是本平台那两次 404——两段互不依赖，白等着排队。
          // 优先级不变：免费逐字 > 本平台逐字 > 免费行级 > 本平台行级。
          var pAmLrc = null;
          if (!skipAmLyr) {
            pAmLrc = amCatalogLyric(item, id).catch(function () { return null; });
          }
          if (!skipAmLyr) {
            var freeLrc = null;
            try { freeLrc = await relayLyric(item); } catch (eFree) { freeLrc = null; }
            if (freeLrc && freeLrc.yrc) {
              try { lgWarn('歌词：' + String(item && item.title || '') + ' 用免费逐字词'); } catch (eFL) { }
              return freeLrc;
            }
            if (freeLrc) lineBest = freeLrc;
          }
          if (pAmLrc) {
            var amLrc = null;
            try { amLrc = await pAmLrc; } catch (eAm) { amLrc = null; }
            if (amLrc && amLrc.yrc) return amLrc;
            if (amLrc && !lineBest) lineBest = amLrc;
          }
          // 交行级词之前再看一眼：词库那条要是刚刚带回了逐字，换它（同 4.9.5 的宽限）
          if (amllLate && amllLate.yrc && (!lineBest || !lineBest.yrc)) {
            try { lgWarn('歌词：' + String(item && item.title || '') + ' 用逐字词库（am-lyrics ' + catForLyr + ' · 逐字·晚到）'); } catch (eAL2) { }
            return amllLate;
          }
          // 4.9.7：扩展词库（lrc.red 约 3000 万首 + AMLL 官方 API）再救一次，能捞到逐字优先
          if (!lineBest || !lineBest.yrc) {
            var extraLyr = null;
            try { extraLyr = await extraWordLyric(item, Number(item.durationMs) || 0, 2400); }
            catch (eEx) { extraLyr = null; }
            if (extraLyr && extraLyr.yrc) {
              try { lgWarn('歌词：' + String(item && item.title || '') + ' 用扩展词库逐字（' + ((extraLyr && extraLyr.src) || 'lrc.red') + '）'); } catch (eExL) { }
              return extraLyr;
            }
            if (extraLyr && !lineBest) lineBest = extraLyr;
          }
          if (lineBest) return lineBest;
          return {};
        },
      },

      'coda.charts@1': {
        /**
         * 官方榜单。Apple 把榜单包成「组」：
         *   results.playlists[0] = { chart:'most-played', name:'热门歌单排行', data:[歌单…] }
         *   results.songs[0]     = { chart:'most-played', name:'热门歌曲排行', data:[歌曲…] }
         * 歌单榜条目本身就是歌单 id，点进去复用歌单详情；
         * 歌曲榜没有可复用 id，用内部标记 chart:songs，预览时现取。
         */
        async getToplists() {
          // 1.5.9：搜索页那条「排行榜」每次进搜索都要重取两轮（歌单组 + 歌曲组），
          // 这里缓存 10 分钟并落盘，换区或重启后也能立刻铺出榜单卡。
          var sf = await storefront();
          var ck = 'am-charts-top:' + SESSION_SLOT;
          var ckey = ck + ':' + sf;
          try {
            if (chartTopCache.key === ckey && Date.now() - chartTopCache.at < 10 * 60 * 1000) {
              // 5.0.2：榜单直接命中也要把前几张卡的预览补上（不挡返回）
              try { warmToplistPreviews(chartTopCache.rows); } catch (eW0) { }
              return chartTopCache.rows;
            }
            if (!chartTopCache.key) {
              var savedTop = JSON.parse(coda.storage.get(ckey, 'null'));
              if (savedTop && savedTop.rows && savedTop.rows.length && Date.now() - (savedTop.at || 0) < 6 * 60 * 60 * 1000) {
                chartTopCache = { key: ckey, at: savedTop.at || 0, rows: savedTop.rows };
                chartTopRefresh(sf);
                try { warmToplistPreviews(savedTop.rows); } catch (eW1) { }
                return savedTop.rows;
              }
            }
          } catch (eT) { }
          var out = [];
          var seen = {};
          try {
            var json = await api('/v1/catalog/' + sf + '/charts', {
              query: { types: 'playlists,songs', limit: '20' },
            });
            var res = (json && json.results) || {};
            var pushGroup = function (groups, makeRow) {
              var list = [].concat(groups || []);
              for (var i = 0; i < list.length; i++) {
                var g = list[i] || {};
                var row = makeRow(g, g.data || []);
                if (!row || !row.id || seen[row.id]) continue;
                seen[row.id] = 1;
                out.push(row);
              }
            };
            pushGroup(res.playlists, function (g, rows) {
              var r = rows[0];
              if (!r) return null;
              var at = r.attributes || {};
              return {
                id: String(r.id),
                title: regionLabel(sf) + ' · ' + (at.name || g.name || 'Apple Music 榜单'),
                // 1.6.9：榜单卡也不能带 type:'chart'，否则宿主记 _kind=chart 后同一条歌单的
                // 详情页星标同样被禁用。榜单位置由 coda.charts@1 本身决定，不靠这个字段。
                type: 'playlist',
                coverUrl: resolveArtwork(at.artwork),
              };
            });
            pushGroup(res.songs, function (g, rows) {
              if (!rows.length) return null;
              var at2 = rows[0].attributes || {};
              return {
                id: 'chart:' + sf + ':songs',
                title: regionLabel(sf) + ' · ' + (g.name || '热门歌曲排行'),
                type: 'playlist',
                coverUrl: resolveArtwork(at2.artwork),
              };
            });
          } catch (e) {
            lgWarn('AM charts failed:', e && e.code, e && e.message);
          }
          if (out.length) {
            chartTopCache = { key: ckey, at: Date.now(), rows: out };
            try { coda.storage.set(ckey, JSON.stringify({ at: Date.now(), rows: out })); } catch (eS) { }
            try { warmToplistPreviews(out); } catch (eW2) { }
          }
          return out;
        },

        async getToplistPreview(chart) {
          var id = keyOf(chart);
          if (!id) return [];
          var cached = previewCache[id];
          if (cached && Date.now() - cached.at < PREVIEW_TTL_MS) return cached.rows;
          // 5.0.2：先把上次落盘的那份端出来（毫秒级），后台预热带去换新
          var savedPv = previewSavedLoad(id);
          if (savedPv) {
            previewCache[id] = { at: savedPv.at || 0, rows: savedPv.rows };
            return savedPv.rows;
          }
          try {
            return await fetchPreviewRows(id);
          } catch (e) {
            return [];
          }
        },
      },

      'library@1': {
        playlistSectionTitle: 'Apple Music 资料库',
        async getUserPlaylists() {
          var tList = Date.now();
          try { sweepCaches(); } catch (e) { }   // 1.8.1：进音乐库时顺手收敛一下内存缓存
          // 列表接口不接受 include=tracks（会返回 HTTP 400），也不带曲目关系；
          // 曲目数要逐条拉详情。原来一条一条串着等，50 个歌单就是 50 次往返，现在分批并发。
          // 1.5.7：「喜爱歌曲」先发出去，排序时只等它的结果，不再排队到最后（省 0.5~1.0 秒）
          // 1.5.2：手上的落盘摘要够定位「喜爱歌曲」了，先发后台核对，前台不等这一轮
          var favSum = favSummaryPersisted();
          var pFavEarly = favSum
            ? Promise.resolve(favSum)
            : favoritePlaylist().catch(function () { return null; });
          if (favSum) { try { refreshFavorite(false).catch(function () { }); } catch (eFavBg) { } }
          var items;
          try {
            // 1.9.2：这份列表 favoritePlaylist / 歌单索引刚拉过，走同一份 45 秒缓存和在途合并，
            // 不再自己发一遍（实测这一发 1.0~1.5 秒）。
            items = await libPlRows();
          } catch (e) {
            if (e && e.code === 'auth-required') throw e;   // 登录过期要让宿主提示重登
            return [];
          }
          // 1.8.1：刚取消收藏的条目 Apple 列表还会残留几十秒，列表和计数都要剔掉
          try {
            items = (items || []).filter(function (x) { return !plIsGone(String((x && x.id) || '')); });
          } catch (e) { }
          if (countDirty) { countBust(); countDirty = false; }
          countLoadSaved();
          var out = new Array(items.length);
          // 1.5.7：喜爱歌单的曲目数上面已经顺手拿到了（meta.total），不用再为它单独发 limit=1；
          // 它的 id 也提前知道，排序不用排队到最后。
          // 1.3.9 提速：曲目数和「喜爱歌单」两条路互不依赖，一起发。
          // 原来是「先等喜爱歌单 → 再逐个数曲目」，串成两轮，蜂窝网白多等半秒多。
          // 1.7.1：资料库条目 → 目录歌单 id。同一个目录歌单在国区/港区各订阅一次时，
          // 资料库里会是两条 p.xxx（名字一个简体一个繁体），靠这张表并成一张卡。
          var catOf = {};
          try {
            for (var ci = 0; ci < items.length; ci++) {
              var it0 = items[ci] || {};
              var rel0 = it0.relationships && it0.relationships.catalog && it0.relationships.catalog.data;
              var cat0 = String((rel0 && rel0[0] && rel0[0].id) ||
                (it0.attributes && it0.attributes.playParams && it0.attributes.playParams.catalogId) || '');
              cat0 = cat0.replace(/^pl\./, '');
              if (/^[0-9a-zA-Z]{3,}$/.test(cat0)) catOf[it0.id] = cat0;
            }
          } catch (eCat) { }
          var nowAt = Date.now();
          // 1.5.2：以前这里一过 30 秒就把整张表清空，落盘那份（10 分钟有效）跟着白存——
          // 音乐库每次进来都要再发 4 个 limit=1，白等半秒。现在改成「旧数先用、后台换新」：
          // 表里的数立刻给，过期了就在后台补，界面不等。
          var countsOld = nowAt - countCacheAt > COUNT_TTL_MS;
          var need = [], staleIdx = [];
          for (var i0 = 0; i0 < items.length; i0++) {
            out[i0] = playlist(items[i0]);
            out[i0].isSubscribed = true;
            if (out[i0].trackCount == null || out[i0].trackCount <= 0) {
              var hitC = countCache[items[i0].id];
              if (hitC) {
                out[i0].trackCount = hitC;
                if (countsOld) staleIdx.push(i0);   // 数在，只是可能变了：后台核对
              } else need.push(i0);
            }
          }
          // 3.0.0：上一轮还在数（宿主切页回来又点一次列表），直接搭同一趟车——不再发一遍，
          // 也不让这一页为「曲目数」再等满一整个 COUNT_WAIT_MS。
          var countsJoined = !!countsPassBusy;
          var countsP = countsJoined ? countsPassBusy : (async function () {
            for (var k = 0; k < need.length; k += PARALLEL) {
              await Promise.all(need.slice(k, k + PARALLEL).map(async function (idx) {
                if (countInflight[items[idx].id]) return;      // 3.0.0：别处正在数
                countInflight[items[idx].id] = 1;
                try {
                  // 只取一条，靠 meta.total 拿准数：比拉整页 tracks 轻得多，也不会撞 40004
                  var cnt = await api('/v1/me/library/playlists/' + items[idx].id + '/tracks', {
                    quiet: true, query: { limit: '1' },
                  });
                  var total = cnt && cnt.meta && cnt.meta.total;
                  if (typeof total === 'number') {
                    out[idx].trackCount = total;
                    countCache[items[idx].id] = total;
                  }
                } catch (e) {
                  // 1.7.1：换成「别区的资料库副本」时 /tracks 会 404（真机日志里就是这条），
                  // 计数按目录 id 再取一次，卡片才不至于连「N 首」都没有。
                  var cidFb = catOf[items[idx].id] || '';
                  if (cidFb) {
                    try {
                      var jFb = await api('/v1/catalog/' + (await storefront()) + '/playlists/' + cidFb + '/tracks', {
                        quiet: true, query: { limit: '1' },
                      });
                      var totFb = jFb && jFb.meta && jFb.meta.total;
                      if (typeof totFb === 'number') {
                        out[idx].trackCount = totFb;
                        countCache[items[idx].id] = totFb;
                      }
                    } catch (e2) { }
                  }
                } finally { delete countInflight[items[idx].id]; }
              }));
            }
          })();
          if (!countsJoined) {
            countsPassBusy = countsP;
            var passDone = function () { if (countsPassBusy === countsP) countsPassBusy = null; };
            countsP.then(passDone, passDone);
          }
          var fiEarly = null;
          try { fiEarly = await pFavEarly; } catch (e) { }
          var favId = (fiEarly && fiEarly.id) || '';
          if (favId && fiEarly && fiEarly.total) {
            for (var fx = 0; fx < items.length; fx++) {
              if (items[fx].id !== favId) continue;
              if (out[fx].trackCount == null || out[fx].trackCount <= 0) {
                out[fx].trackCount = fiEarly.total;
                countCache[items[fx].id] = fiEarly.total;
              }
              break;
            }
          }
          // 3.0.0：曲目数是一条一条问 limit=1 的，库大时「歌单页要等两三秒」几乎全花在这一轮上。
          // 现在最多等 COUNT_WAIT_MS：到点先把列表交出去，剩下的到齐后落盘并让宿主重取一次。
          var countsWaiting = false;
          var waitCap = countsJoined ? 250 : (need.length <= COUNT_WAIT_SMALL ? 0 : COUNT_WAIT_MS);
          if (!waitCap) {
            try { await countsP; } catch (e) { }          // 小库（常见情况）行为不变：等齐
          } else {
            try { countsWaiting = !!(await raceMs(countsP.then(function () { return false; }), waitCap, true)); } catch (e) { }
          }
          if (countsWaiting) {
            countsP.then(function () {
              try { countSave(); } catch (eC0) { }
              if (pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (eC1) { } }
            }, function () { });
          }
          if (staleIdx.length) countRefreshBackground(items, staleIdx);
          else { countCacheAt = Date.now(); }
          for (var i = 0; i < items.length; i++) {
            // 1.7.3：以前这里给每个资料库歌单都写 isLiked:true，宿主据此落成 pluginData._liked，
            // 于是资料库里每个歌单都被当成「我喜欢」：收藏星被判成「我喜欢」永久禁用（灰、点不动），
            // 宿主挑「我喜欢」时也可能挑错歌单，喜欢列表/播放页的星跟着失真。
            // 只给真正的「喜爱歌曲」留这个标记，其余歌单用 isSubscribed 表达「已收藏」。
            out[i].isLiked = isFavLibraryRow(items[i].id, out[i].title, favId);
            out[i].isSubscribed = true;
          }
          // 3.7.4：卡片右上和歌单页页头那个「N 首歌曲」读的都是资料库歌单行上的 trackCount，
          // 服务端这份永远不含本机收藏（账号区目录里没有那只录音）。不补的话会出现
          // 「卡片 44、点进去列表 45 条」的错位，用户还是觉得收藏没成功。
          try {
            var localN = pendingLocalCount();
            if (localN > 0) {
              for (var fz = 0; fz < out.length; fz++) {
                if (!isFavLibraryRow(out[fz].id, out[fz].title, favId)) continue;
                out[fz].trackCount = Number(out[fz].trackCount || 0) + localN;
                break;
              }
            }
          } catch (eFZ) { }
          try { countSave(); } catch (e) { }
          // 原版资料库歌单同样是「最近添加」在前
          // 1.5.5：真机反复验证到一条宿主自己的约定——资料库列表里**第一张**歌单的菜单没有
          // 「取消收藏」，从第二张起才有（15:38 第一张「音乐新发现」没有，掉到第二位后就有了）。
          // 这跟插件给的字段无关，宿主只认位置。所以把真正的「喜爱歌曲」永远钉在第一位：
          // 它本来就该是取消不了的那一个，其余歌单退回常规排序、都能正常取消收藏。
          var favId = '';
          try { var fi = await pFavEarly; favId = (fi && fi.id) || ''; } catch (e) { }
          // 1.7.1：同一个目录歌单被不同区服各订阅一次 → 列表里两张同封面卡，
          // 一张还没曲目数。这里并成一张，留数更全的那条。
          var dedupRes = dedupeLibPlaylists(out, catOf, favId);
          out = dedupRes.rows || out;
          out.sort(function (x, y) {
            if (favId) {
              if (x.id === favId) return -1;
              if (y.id === favId) return 1;
            }
            return String((y.data && y.data.dateAdded) || '').localeCompare(String((x.data && x.data.dateAdded) || ''));
          });
          try { lgWarn('AM 资料库：歌单列表 ' + out.length + ' 个，用时 ' + (Date.now() - tList) + 'ms'); } catch (e9) { }
          prefetchPlaylistDetails(out);
          return out;
        },
        async getLikedSongs() {
          // 宿主用这个列表算出 likedTrackIDs，播放页那颗星就是查它。
          // 原来读 /v1/me/library/songs，那是「资料库里的歌」，不是「喜欢的歌」：
          // 刚在播放页点的星只写了评分，歌没进资料库，于是下一次刷新星就灭了。
          // 现在优先读真正的「喜爱歌曲」歌单——评分会立刻把歌加进这儿，id 也和歌单页一致。
          // 1.3.9 提速：这份列表要「读歌单 → 拉曲目 → 批量查评分」，冷启动能磨掉三四秒。
          // 落盘一份，进来先用上次的（宿主只拿它算星星和「N 首喜欢」），后台再换新。
          if (!likedForceFresh) {
            // 3.1.0：这里先按「手上有没有这份集合」决定要不要后台换新。
            // favoritePlaylist 在缓存过期时一定会踢一次后台刷新（且限最小间隔 / 限流期不发），
            // 所以渲染路径既能跟上官方 App 的改动，又不会把请求打满。
            if (favCache && favCache.info) {
              try { favoritePlaylist(false).catch(function () { }); } catch (eKick) { }
            }
            // 3.1.0：手上有「活的」收藏集合（内存里刚读过、3 秒内）就直接用它建列表，
            // 别拿落盘的 10 分钟快照挡在前面——那份是冷启动兜底，也是「官方 App 改了
            // 半分钟才反应」的根子。映射结果按 rowsAt 记住，一页几十首不会重复算。
            var liveInfo = favCache && favCache.info;
            if (liveInfo && liveInfo.rows && liveInfo.rows.length &&
                Date.now() - (liveInfo.rowsAt || 0) < 90 * 1000) {
              if (likedMemo.at !== liveInfo.rowsAt) {
                likedMemo = { at: liveInfo.rowsAt, base: favRemapRows(liveInfo.rows.map(song)) };
                // Apple 偶发把收藏从歌单里掉出去（真机日志里反复出现）：自愈那一轮放到
                // 后台跑，别让它在渲染路径上多等一跳。
                try { watchGuard(likedMemo.base).catch(function () { }); } catch (eWg) { }
              }
              var liveList = unlikedFilter(pendingFill(likedMemo.base.slice()));
              if (liveList.length) {
                if (Date.now() - likedPersistAt > 30 * 1000) { likedPersistAt = Date.now(); likedSave(liveList); }
                return liveList;
              }
            }
            var savedLiked = likedSavedTake();
            if (savedLiked) {
              likedSongsRefreshKick();
              // 落盘快照同样要过补偿/屏蔽表，否则刚点的星会被旧快照顶回去
              return unlikedFilter(pendingFill(savedLiked.slice()));
            }
          }
          // 3.1.0：正在限流冷却期里，这条路必然失败，却也要白白等上一秒多（重试退避）。
          // 直接用手上的状态回答：落盘快照 + 限流期间记下的意图；冷却结束后 throttleTimer
          // 会叫宿主重取一遍。
          if (paceCold()) {
            coda.log.info('AM 喜欢列表：限流冷却中，先用本地状态回答');
            return unlikedFilter(pendingFill((likedSavedTake() || []).slice()));
          }
          var tLiked = Date.now();
          try {
            var info = await favoritePlaylist();
            if (info && info.id) {
              // 1.9.2：条数看着对、又是同一份 info 刚读的，就不再重发一次 /tracks
              var rows = (info.rows && info.rows.length && Date.now() - (info.rowsAt || 0) < 60 * 1000)
                ? info.rows
                : await libraryPlaylistTracks(info.id);
              if (rows.length) {
                var mapped = favRemapRows(rows.map(song));
                // 5.2.1：这条列表以前完全不做补全，行里的艺人全是空 id——播放页、
                // 歌单页的歌手名于是永远点不动。这里补一次，补到就随列表一起落盘。
                try { await hydrateArtistIds(mapped); } catch (eHY) { }
                var fixedCount = 0;
                try { fixedCount = await watchGuard(mapped) || 0; } catch (e) { }
                // 1.3.2 起不再附加 i.xxx：宿主 id 是目录 id 的哈希，同一首歌本来就对得上，
                // 附加那套只会把集合条数翻倍。真遇到旧队列形态，靠收藏时记下的补偿表兜。
                var likedList = pendingFill(mapped);
                likedList = unlikedFilter(likedList);
                var bits = ['AM 喜欢：' + rows.length + ' 首', '集合 ' + likedList.length];
                if (likedList._unlikedHidden) bits.push('屏蔽 ' + likedList._unlikedHidden);
                if (likedList._pendingAdded) bits.push('补 ' + likedList._pendingAdded);
                if (fixedCount) bits.push('补回 ' + fixedCount);
                var probe = storageProbe();
                if (probe) bits.push(probe);
                bits.push('首条 ' + String((mapped[0] || {}).id));
                bits.push('用时 ' + (Date.now() - tLiked) + 'ms');
                lgWarn(bits.join(' · '));
                likedSave(likedList);
                return likedList;
              }
            }
          } catch (e) {
            lgWarn('AM 喜欢列表：读「喜爱歌曲」失败 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
          }
          // 3.1.0：冷启动就撞上限流/断网时，这条兜底也会一起失败。以前它把异常抛出去，
          // 宿主拿到空集合——用户刚点的星立刻灭掉。这里改成「兜底失败就拿空列表」，
          // 后面的 pendingFill 会把限流期间记下的意图补成条目，星至少按用户意图亮着。
          var fallback = [];
          try { fallback = await libraryAll('/v1/me/library/songs', song, 800); }
          catch (eLb) { coda.log.info('AM 喜欢列表：资料库兜底也读不到 ' + (eLb && eLb.message)); }
          if (fallback.length) fallback = await hydrateArtistIds(fallback);
          // 1.4.3 资料库 ≠ 喜欢：iOS 16 里点心会顺带入库，但「添加到资料库」只是加库、
          // 不是喜欢。兜底路径以前直接把整个资料库当成喜欢集合，导致只加库没点心的歌
          // 星也全亮，官方 App 那边两套状态看起来就在打架。这里按评分再筛一遍。
          // 评分按目录 id 问：资料库那套 i.xxx 在真机上评分接口回 400，只有目录 id 认
          var probe = fallback.map(function (x) {
            var cid = x && x.data && x.data.catalogId;
            return cid ? { id: cid } : x;
          });
          var rated = {};
          try { rated = await ratingsFor(probe); } catch (e) { rated = {}; }
          if (Object.keys(rated).length) {
            var onlyRated = fallback.filter(function (x) {
              if (rated[keyOf(x)] === 1) return true;
              var cid = x && x.data && x.data.catalogId;
              return !!(cid && rated[cid] === 1);
            });
            lgWarn('AM 喜欢列表：读不到「喜爱歌曲」，按资料库评分筛出 ' + onlyRated.length + '/' + fallback.length + ' 首');
            fallback = onlyRated;
          }
          return pendingFill(await markLiked(fallback));
        },
        async getUserAlbums() {
          var buildAlbums = async function () {
            var rows0 = await libraryAll('/v1/me/library/albums', album, 300);
            // 资料库里的专辑当然已收藏，列表页的勾直接点亮，不用等详情
            for (var i0 = 0; i0 < rows0.length; i0++) rows0[i0].isLiked = true;
            // 原版资料库默认按「最近添加」倒序，接口顺序不保证
            rows0.sort(function (x, y) {
              return String((y.data && y.data.dateAdded) || '').localeCompare(String((x.data && x.data.dateAdded) || ''));
            });
            try { albNamesApply(rows0); albNamesKick(rows0); } catch (eAlb) { }
            albumRowsCache = { at: Date.now(), rows: rows0 };
            libRowsPersistSave('albums', rows0);
            return rows0;
          };
          if (albumRowsCache && Date.now() - albumRowsCache.at < ALBUM_ROWS_TTL_MS) return albumRowsCache.rows;
          // 1.5.2：手上有落盘的就先给，后台换新（后台还在跑时别重复发请求）
          if (albumRowsCache && libRowsPending['albums']) return albumRowsCache.rows;
          if (!albumRowsCache) {
            var savedAlb = libRowsPersistTake('albums');
            if (savedAlb) {
              albumRowsCache = { at: 0, rows: savedAlb };
              libRowsRefresh('albums', buildAlbums);
              return savedAlb;
            }
          }
          return await buildAlbums();
        },
        /** 艺人关注已整体移除（1.5.6）：宿主问就回空，音乐库不再出现「关注歌手」一行 */
        async getFollowedArtists() { return []; },
        async getRecentSongs(limit) {
          limit = numOr(limit, 20);
          // 以前问的是 recently-added（最近添加），语义不对；先要真的播放记录，
          // 端点拿不到再退回「最近添加」，至少列表不是空的。
          try {
            var json = await api('/v1/me/recent/played/tracks', { quiet: true, query: { limit: String(limit) } });
            var rows = dataList(json);
            if (rows.length) {
              var played = rows.slice(0, limit).map(function (x) {
                var a = x.attributes || {};
                return { song: song(x), playedAt: a.lastPlayedDate ? Date.parse(a.lastPlayedDate) : undefined };
              });
              await hydrateArtistIds(played.map(function (p) { return p.song; }));
              return played;
            }
          } catch (e) { /* 退回下面的最近添加 */ }
          try {
            var added = await api('/v1/me/library/recently-added', { quiet: true, query: { limit: String(limit) } });
            var recent = dataList(added).map(function (x) {
              return { song: song(x), playedAt: undefined };
            }).slice(0, limit);
            await hydrateArtistIds(recent.map(function (p) { return p.song; }));
            return recent;
          } catch (e) {
            return [];
          }
        },
      },

      'recommendations@1': {
        async getRecommendedCollections(limit) {
          var parts = await Promise.all([recommendationItems(), browsePlaylists()]);
          var recPl = parts[0].filter(function (c) { return c.type === 'playlists'; }).map(playlist);
          var out = dedupById(recPl.concat(parts[1]));
          if (!out.length) {
            // 1.4.1：账号推荐 + 网页货架都空时，至少给一批本区热门歌单
            var topPl2 = await catalogTopPlaylists(20).catch(function () { return []; });
            out = dedupById(topPl2.map(playlist));
          }
          // 关狂暴：宿主没走 home feed 直接问这里时，也别一次端 20 张上去
          var cap = rageOn() ? (limit || 20) : Math.min(limit || HOME_SLIM_PLAYLISTS, HOME_SLIM_PLAYLISTS);
          return out.slice(0, cap);
        },

        async getRecommendedSongs() {
          var parts = await Promise.all([recommendationItems(), browseSongs()]);
          var recSg = parts[0].filter(function (c) { return c.type === 'songs'; }).map(song);
          return await hydrateArtistIds(dedupById(recSg.concat(parts[1])));
        },
      },

      'coda.home@1': {
        // Declare the home feed block so the host requests the recommended
        // playlists slot. getHomeFeed returns the collections directly; the
        // recommendations@1 methods remain as the host's fallback.
        modules: ['playlists', 'songs'],
        blocks: [
          { slot: 'playlists', title: '推荐歌单', layout: 'playlists', optional: true },
          { slot: 'songs', title: '为你推荐', layout: 'songs', optional: true },
        ],
        async getHomeFeed(refresh) {
          if (refresh) {
            recCache = null;
            homeSongsCache = { at: 0, items: [] };   // 下拉刷新要真的重取，不能拿三分钟前的
          }
          // 公开编辑货架不依赖登录，先拿它打底。登录过期、推荐接口 401、网络抖一下，
          // 都不该让整页变成「无内容」——那正是旧版直接抛 auth-required 的后果。
          // 三段取数互不依赖，一起发：原来是 browse → rec → songs 串行，首屏得等三个往返。
          var pubP = browsePlaylists().catch(function (e) {
            lgWarn('AM home browse failed:', e && e.code, e && e.message);
            return [];
          });
          // 1.0.1：换区时账号推荐（永远按账号地区）会让整页看起来还是原区，直接跳过
          var recP = (hasSession() && !REGION_OVERRIDE) ? recommendationItems().catch(function (e) {
            lgWarn('AM home rec failed:', e && e.code, e && e.message);
            return [];
          }) : Promise.resolve([]);
          var songsP = homeSongs(12).catch(function () { return []; });
          var got = await Promise.all([pubP, recP, songsP]);
          var pub = got[0] || [];
          var recPl = (got[1] || []).filter(function (c) { return c.type === 'playlists'; }).map(playlist);
          var merged = dedupById(recPl.concat(pub));
          if (!merged.length) {
            // 1.4.1：推荐页也别空着——账号推荐拿不到、网页货架又没解析出来时，用本区热门歌单榜顶上
            var topH = await catalogTopPlaylists(20).catch(function () { return []; });
            merged = dedupById(topH.map(playlist));
          }
          var homeSlim = !rageOn();
          if (homeSlim && merged.length > HOME_SLIM_PLAYLISTS) merged = merged.slice(0, HOME_SLIM_PLAYLISTS);
          coda.log.info('AM home feed: login=' + (hasSession() ? 1 : 0) + ' rec=' + recPl.length + ' pub=' + pub.length + ' out=' + merged.length);
          if (homeSlim) {
            try { lgWarn('AM 推荐页：推荐歌单 ' + merged.length + ' 个（关狂暴，最多 ' + HOME_SLIM_PLAYLISTS + ' 个）'); } catch (eHs) { }
          }
          var feed = { playlists: merged };
          // 原版「现在就听」下面是横向的歌曲/新专辑货架，这里一起给宿主
          var songsOut = got[2] || [];
          // 5.2.8：推荐歌曲一直是裸映射，专辑/艺人关系都没有——播放页点封面点不动，
          // 歌手名也是死文字。这里补一轮（12 首一次批量，命中记忆零请求）。
          if (songsOut.length) { try { await raceMs(hydrateArtistIds(songsOut), ALBUM_AWAIT_MS, null); } catch (eHF) { } }
          if (songsOut.length) feed.songs = songsOut;
          return feed;
        },

        /** 首页歌曲位：推荐歌曲 + 编辑货架歌曲，去重后按原顺序取前 N 首 */
        async getHomeSongs(limit) {
          return await hydrateArtistIds(await homeSongs(numOr(limit, 12)));
        },
      },

      /*
       * 1.4.4：探索页按「分类」分行。
       * 宿主的规矩：shelves 里 tier 相同的会合并成一格（tier=curated 就是「编辑精选」一格，
       * 所有分类挤成一行，点进去才按分类展开）。给每个分类单独的 tier，宿主就一分类一行。
       * 静态 shelves 会在货架抓回来后刷新一次，所以首屏就能看到分类，不用先点。
       */
      'explore@1': EXPLORE_CAPS,

      'coda.browse@1': {
        async getNewAlbums(limit, offset) {
          var albums = await browseAlbums();
          var start = offset || 0;
          return albums.slice(start, start + (limit || 50));
        },
      },

      'catalog@1': {
        async getPlaylistDetail(pl) {
          // Catalog playlists use `pl.` ids; library playlists use `p.`.
          // Routing a `pl.` id to the library endpoint 404s.
          var id = keyOf(pl);
          if (!id) throw coda.sources.error('unsupported', '缺少歌单 id');
          // 1.5.9：歌曲榜（chart:<区>:songs）是插件自己造的伪 id，以前点开会被当成
          // 资料库歌单去取，注定 404 → 宿主整页「加载失败 / 暂不支持」。这里直接按榜单
          // 现拼一个只读歌单，点开就能看榜、能播。
          if (id.indexOf('chart:') === 0) {
            var tChart0 = Date.now();
            var partsC = id.split(':');
            var sfC = REGION_CODES[partsC[1]] ? partsC[1] : await storefront();
            var kindC = partsC[2] || 'songs';
            // 2.4.28：歌曲榜是插件自己造的伪 id，以前没有兜底——限流或断网时点开就是
            // 宿主那句「加载失败」。现在把拼好的榜单落盘 6 小时，取数失败就先出落盘那份。
            var ckC = 'am-chartrows:' + SESSION_SLOT + ':' + id;
            var savedC = null;
            try { savedC = JSON.parse(coda.storage.get(ckC, 'null')); } catch (eS0) { savedC = null; }
            var rowsC = null, grpNameC = '';
            // 5.0.9：榜单【落盘秒开】。真机蜂窝上这一发 charts 100 首要 700~1000ms，
            // 而榜单半天才动几名——手上那份 3 小时内的落盘完全够看。先拿落盘立刻出页，
            // 同一发在后台换新落盘，下次进来就是新的；没落盘才走网络。
            var chartFresh = !!(savedC && savedC.rows && savedC.rows.length && (Date.now() - (savedC.at || 0) < 3 * 3600 * 1000));
            if (chartFresh) {
              rowsC = savedC.rows;
              grpNameC = savedC.name || '';
              try {
                (async function () {
                  try {
                    var jBg = await api('/v1/catalog/' + sfC + '/charts', { quiet: true, query: { types: kindC, limit: '100' } });
                    var gBg = (((jBg || {}).results || {})[kindC] || [])[0] || {};
                    if (gBg.data && gBg.data.length) {
                      coda.storage.set(ckC, JSON.stringify({ at: Date.now(), name: gBg.name || '', rows: gBg.data }));
                    }
                  } catch (eBg) { }
                })();
              } catch (eBg2) { }
            } else try {
              var jC = await api('/v1/catalog/' + sfC + '/charts', { query: { types: kindC, limit: '100' } });
              var grpC = (((jC || {}).results || {})[kindC] || [])[0] || {};
              rowsC = grpC.data || [];
              grpNameC = grpC.name || '';
              if (rowsC.length) { try { coda.storage.set(ckC, JSON.stringify({ at: Date.now(), name: grpNameC, rows: rowsC })); } catch (eS1) { } }
            } catch (eC2) {
              if (savedC && savedC.rows && savedC.rows.length && Date.now() - (savedC.at || 0) < 6 * 3600 * 1000) {
                rowsC = savedC.rows;
                grpNameC = savedC.name || '';
                try { lgWarn('AM 榜单：' + id + ' 取数失败，先用 ' + Math.round((Date.now() - (savedC.at || 0)) / 60000) + ' 分钟前那份'); } catch (eC3) { }
              } else { throw eC2; }
            }
            var firstC = rowsC[0] || {};
            var atC = firstC.attributes || {};
            var pvC = playlist({ id: id, attributes: { name: regionLabel(sfC) + ' · ' + (grpNameC || '热门歌曲排行'), artwork: atC.artwork } });
            pvC.id = id;
            pvC.data = pvC.data || {};
            pvC.data.catalogId = '';
            pvC.title = regionLabel(sfC) + ' · ' + (grpNameC || '热门歌曲排行');
            pvC.isLiked = false;
            pvC.isSubscribed = false;
            pvC.isOwned = false;
            pvC.data._liked = false;
            // 5.0.4：榜单（chart:xx:songs）以前完全没走「曲目锁国区」——外区榜单
            // 里中文歌/日文歌全是当地写法，进页面看到英文名，拿去中文音源也搜不到。
            // 这里先套上已经学到的国区名（零请求），再把没学到的丢后台按 isrc 批量补。
            // 5.0.6 提速：先把已学到的国区名同步套上 → 立刻映射歌曲并开始补艺人 id，
            // 名字的联网补齐和艺人补全并发跑，不再一段等完再等下一段。
            try { zhApplyRowNames(rowsC); } catch (eZC0) { }
            var tChart1 = Date.now();
            // 5.0.9：秒开的落盘行上一轮早就套过名，别再等一轮预算（行内已有名字就用）。
            if (!chartFresh) { try { await zhFillNow(rowsC, 360); } catch (eZCN) { } }
            try { zhFillBackfill(zhMissIsrcs(rowsC)); } catch (eZB) { }
            var songsC = rowsC.slice(0, 100).map(song);      // 名字以补完后的行为准（100 条 <1ms）
            var tChart2 = Date.now();
            // 5.0.7 提速：艺人 id 补全【不再挡住首屏】。行上的歌手名是榜单数据自带的，
            // 首屏不缺字；id 只决定歌手名点不点得动，后台补完落进 artMemo/名字缓存，下次进来就有。
            // 以前这里 await 一整轮（真机蜂窝上就是 300~420ms 干等）。
            try { await raceMs(hydrateArtistIds(songsC), ALBUM_AWAIT_MS, null); } catch (eHyC) { }
            try { markLiked(songsC, null); } catch (eC) { }
            try {
              lgWarn('AM 榜单页：' + id + ' ' + songsC.length + ' 首 · ' + (Date.now() - tChart0) + 'ms' +
                (chartFresh ? '（落盘秒开·后台换新）' : (savedC ? '（落盘兜底可用）' : '')) + '｜取数 ' + (tChart1 - tChart0) + ' · 套名 ' + (tChart2 - tChart1) + ' · 补全');
            } catch (eCt) { }
            return { playlist: pvC, songs: songsC, isLiked: false, isSubscribed: false, isOwned: false };
          }
          if (id.indexOf('pl.') === 0) {
            var tDetCat = Date.now();
            // 1.5.7：店面、收藏索引、喜爱歌单都不依赖详情，一起发出去，别等详情回来才排队
            var pSfCat = storefront().catch(function () { return ''; });
            // 1.5.9：收藏索引 / 喜爱歌曲不再串在详情前面等。有缓存直接用，没缓存就放后台，
            // 星标状态最多晚两百毫秒，页面先出来（外区歌单点开慢主要慢在这两跳）。
            var idxCatNow = (libPlIndex && Date.now() - libPlIndex.at < LIBPL_TTL_MS) ? libPlIndex : null;
            if (!idxCatNow) { try { libraryPlaylistIndex().catch(function () { }); } catch (eIx) { } }
            var favNow = (favCache && favCache.info) ? favCache.info.ids : null;
            if (!favNow) { try { favoriteIds().catch(function () { }); } catch (eFv) { } }
            // 1.6.6 提速：同一个歌单 3 分钟内再打开（返回上一页又点进来、换歌再回列表）
            // 直接用手上这份详情和曲目，不再重发一次「详情 + 整批 songs」的往返。
            // 1.5.9：内存没命中就看落盘那份（重启后第一次点开也是 1ms 级），后台再核一次。
            var cachedCat = plDetailGet('pl:' + id);
            var catFromDisk = false;
            if (!cachedCat) { cachedCat = plDiskGet('pl:' + id); catFromDisk = !!cachedCat; }
            var itemCat = null, tracksCat = null, catLocked = false;
            if (cachedCat) {
              itemCat = cachedCat.item;
              tracksCat = cachedCat.tracks;
              if (catFromDisk || Date.now() - (cachedCat.at || 0) > 90 * 1000) plWarmCatalog(id);
            } else {
              // 5.1.1：同一个 id 几乎同时被叫两次（首页卡片预取 + 用户点进详情）以前各发一份
              // 100 首的整包，蜂窝网上白等一整跳（真机日志里同一 id 200ms 内出现两条 800/1000ms）。
              // 现在同一 id 只跑一发网络，后来的直接共用在途结果。
              var inflP = plDetInflight[id];
              if (!inflP) {
                inflP = (async function () {
                  var json = await catalogFetch('playlists', id, { include: 'tracks' });
                  var it = dataList(json)[0] || pl;
                  // 用 catalogFetch 实际命中的店面拼补页地址，跨区歌单不会因为店面不同 404
                  var sfvCat = lastCatalogStorefront || await pSfCat || await storefront();
                  var tr = await playlistTracks(it, '/v1/catalog/' + sfvCat + '/playlists/' + id);
                  // 2.4.26：落到外区那条时，曲目名按 isrc 锁成国区写法，
                  // 放歌时跨源匹配才认得出「同一个录音」。
                  var lk = false;
                  if (detailLockOn() && lastCatalogStorefront !== CN_SF) {
                    try { await libTracksLock(tr); lk = true; } catch (eLk4) { }
                  }
                  plDetailSet('pl:' + id, it, tr);
                  return { item: it, tracks: tr, locked: lk };
                })();
                plDetInflight[id] = inflP;
                (function (pp) {
                  var clear = function () { if (plDetInflight[id] === pp) delete plDetInflight[id]; };
                  pp.then(clear, clear);
                })(inflP);
              }
              var gotDet;
              try { gotDet = await inflP; } catch (eInf) {
                if (plDetInflight[id] === inflP) delete plDetInflight[id];
                throw eInf;
              }
              itemCat = gotDet.item;
              tracksCat = gotDet.tracks;
              catLocked = !!gotDet.locked;
            }
            var plOut = playlist(itemCat);
            // 1.5.9：一行时耗，方便核对「外区歌单点开」到底慢在取数还是慢在渲染。
            // 5.0.7：改成末尾一次性输出分段（取数 / 锁名 / 艺人后台），只留一行不刷屏。
            var tDetData = Date.now();
            var srcTag = cachedCat ? (catFromDisk ? '落盘' : '内存') : '网络';
            var totalDur = 0;
            for (var ti = 0; ti < tracksCat.length; ti++) {
              var dm = tracksCat[ti].attributes && tracksCat[ti].attributes.durationInMillis;
              if (dm) totalDur += dm;
            }
            if (totalDur) plOut.durationMs = totalDur;
            plOut.data.catalogId = id;   // 收藏/取消都要用它
            try {
              // 1.6.6：资料库里同名副本（Apple 不返回 catalogId）认成同一个歌单，星才是实心
              var idxCat = idxCatNow;
              if (!idxCat) idxCat = await raceMs(libraryPlaylistIndex(), 250, null);
              if (idxCat) {
                plMapLearnByName(idxCat, id, plOut.title);
                plOut.isLiked = playlistLiked(plOut, idxCat);
              } else {
                // 索引还没回来：先认本地那份「刚收藏」的乐观标记，别让星瞬间变空心
                var optCat = {};
                try { optCat = plLikedMap() || {}; } catch (eOpt) { }
                plOut.isLiked = !!optCat[id];
              }
            } catch (e) { }
            // 3.0.0：曲目名锁国区、歌单名锁国区这两件事互不依赖，以前串成两跳（外区歌单各多等一整轮）。
            // 详情分支里已经锁过一次的曲目不再重复锁。
            // 5.0.6 提速：以前「曲目锁国区 / 歌单名锁国区」等完，才串行去补最爱状态和艺人 id，
            // 三段预算叠起来最多 1.2 秒干等。现在：
            //   ① 先把已经学到的国区名同步套上（零请求）→ 直接映射歌曲，页面要的东西立刻齐；
            //   ② 锁名、锁标题、最爱列表、艺人补全四件事并发；
            //   ③ 锁完若真学到新名字，再重建一次歌曲（100 条 <1ms，艺人 id 走 artMemo 记忆，不再请求）。
            try { zhApplyRowNames(tracksCat); } catch (eZn0) { }
            var songsCat = tracksCat.map(song);
            // 5.5.0：补全这一发**先发出去**，用这一版映射当种子——补到的东西会落进
            // artMemo / albumById / 专辑名倒排表；等锁名回来重建歌曲时，`song()` 直接
            // 从记忆里拿到专辑 id 和艺人 id，宿主那行的封面/专辑名/歌手名才可点。
            // 以前是锁完全部再补，900ms 的等待窗被锁名的两发批量请求吃掉一大半。
            var pHydCat = hydrateArtistIds(songsCat);
            var favP = favNow ? Promise.resolve(favNow) : raceMs(favoriteIds(), 300, null).catch(function () { return null; });
            var lockP = Promise.all([
              catLocked ? null : libTracksLock(tracksCat).catch(function () { return null; }),
              libTitleLock(plOut, itemCat).catch(function () { return null; }),
            ]).catch(function () { return null; });
            try { await lockP; } catch (eLk) { }
            if (!catLocked) songsCat = tracksCat.map(song);   // 锁完重建一次，名字立刻是国区写法
            var tDetLock = Date.now();
            // 5.0.7 提速：艺人 id 补全挪到后台。行的歌手名本来就有，id 只影响「点歌手名」
            // 能不能跳；后台补完写进 artMemo（内存 30 分钟 / 落盘 7 天），下次点开直接命中。
            // 以前这里 await 一整轮，外区歌单白白多等 300~420ms。
            try { await raceMs(pHydCat, ALBUM_AWAIT_MS, null); } catch (eHy2) { }
            var favCat = null;
            try { favCat = await favP; } catch (e) { favCat = null; }
            await markLiked(songsCat, favCat);
            try {
              lgWarn('AM 歌单详情：' + id + ' ' + tracksCat.length + ' 首 · 总 ' + (Date.now() - tDetCat) + 'ms（' + srcTag + '）' +
                '｜取数 ' + (tDetData - tDetCat) + ' · 锁名 ' + (tDetLock - tDetData) + ' · 艺人后台');
            } catch (eDT) { }
            // 1.6.7：宿主的歌单详情星标读的是**结果顶层**的 isLiked（网易云 / QQ / 汽水 / 酷狗
            // 都是这么返回的）。以前只写 playlist.isLiked，宿主拿到 nil 就把那颗星画成灰色不可点，
            // 点了也不发 subscribePlaylist —— 真机上「按钮都是灰的、点了没反应」就是这么来的。
            var likedCatOut = plOut.isLiked === true;
            // 1.6.8：宿主 Playlist 模型的字段表里是 ownerID / isOwned / isSubscribed（没有 isLiked），
            // 歌单详情那颗星读的是 isSubscribed；缺这个字段宿主就当成「状态未知」把星画灰、禁用点击。
            // 两个位置都写：playlist 对象上 + 结果顶层。
            plOut.isSubscribed = likedCatOut;
            plOut.isOwned = false;
            // 1.6.9：isLiked 在宿主里是「我喜欢」的语义（会写进 pluginData._liked，命
            // isFavoritesPlaylist ⇒ 星标直接禁用、卡片还变成心心图标）。目录歌单的「已收藏」
            // 只能走 isSubscribed，isLiked 必须为假，否则刚收藏成功星就点不动了。
            plOut.isLiked = false;
            plOut.data._liked = false;   // 宿主会把它并入 pluginData，顺手洗掉列表阶段留下的旧标记
            return {
              playlist: plOut,
              songs: songsCat,
              isLiked: false,
              isSubscribed: likedCatOut,
              isOwned: false,
            };
          }
          // 1.7.4：这条 p. 歌单刚被取消收藏，Apple 侧已经 404。宿主会回头再取一次详情，
          // 这里直接给「未收藏」的干净详情，别把 404 抛给宿主、也别再画回实心星。
          if (plIsGone(id)) {
            var stillIn = false;
            try { var gi0 = await libraryPlaylistIndex(); stillIn = !!(gi0 && gi0.byId[id]); } catch (e) { }
            if (!stillIn) {
              var gonePl = playlist(pl);
              gonePl.id = id;
              gonePl.data = gonePl.data || {};
              gonePl.data._liked = false;
              gonePl.isLiked = false;
              gonePl.isSubscribed = false;
              gonePl.isOwned = false;
              return { playlist: gonePl, songs: [], isLiked: false, isSubscribed: false, isOwned: false };
            }
          }
          // 资料库歌单：include=tracks 会撞 40004，曲目改从 /tracks 子资源取。
          // 1.5.7 提速：详情 / 曲目 / 歌单索引 / 喜爱歌单四件事互不依赖，一次并发发出去，
          // 总耗时从「四段串行」(真机 4.4 秒) 降到最慢那一条（约 0.7 秒）。
          var pIdx = libraryPlaylistIndex();
          var pFav = favoriteIds();
          var cachedLib = plDetailGet('p:' + id);
          var item = null, tracks = null;
          var libFresh = false;
          if (cachedLib) {
            item = cachedLib.item;
            tracks = cachedLib.tracks;
          } else {
            var pItem = api('/v1/me/library/playlists/' + id, { quiet: true });
            pItem.catch(function () { });          // 失败由下面统一报，别留未处理的 rejection
            var pTracks = libraryPlaylistTracks(id);
            pTracks.catch(function () { });
            try {
              var j2 = await pItem;
              item = dataList(j2)[0] || pl;
              libFresh = true;                  // 这次是真从资料库取到的
            } catch (e) {
              throw (/404/.test(String(e && e.message)) ? coda.sources.error('unsupported', '这个歌单不在你的资料库里') : e);
            }
            try {
              tracks = await pTracks;
            } catch (e) {
              tracks = [];   // 曲目拿不到也别让整页崩掉，歌单信息照样显示
              lgWarn('AM 歌单详情：' + id + ' 曲目取不到 ' + (e && e.message));
              // 1.7.1：换区后的资料库副本 /tracks 会 404，但歌单本身在目录里还在。
              // 按目录 id 再取一次，点进去才不是空页。
              var catFb = '';
              try {
                var relFb = item && item.relationships && item.relationships.catalog && item.relationships.catalog.data;
                catFb = String((relFb && relFb[0] && relFb[0].id) ||
                  (item && item.attributes && item.attributes.playParams && item.attributes.playParams.catalogId) || '').replace(/^pl\./, '');
              } catch (eFb) { }
              if (catFb) {
                try {
                  var jFb2 = await libApiCatalog('/playlists/' + catFb + '/tracks', {
                    quiet: true, query: { limit: '100' },
                  });
                  tracks = dataList(jFb2);
                  lgWarn('AM 歌单详情：' + id + ' 改用目录 ' + catFb + ' 取到 ' + tracks.length + ' 首（' + (lastCatalogStorefront || '') + '）');
                } catch (eFb2) { }
              }
            }
            plDetailSet('p:' + id, item, tracks);
          }
          var idx = null;
          try { idx = await pIdx; } catch (e) { idx = null; }
          var fav = null;
          try { fav = await pFav; } catch (e) { fav = null; }
          var plLib = playlist(item);
          // 1.7.3：页头名字也跟当前内容区服走（资料库条目记的是订阅时那个区的语言）。
          // 这里只用列表已经缓存下来的名字，不再多发请求。
          try {
            var sfD = sfNowSync();
            var nmD = plNameGet(sfD, id);
            if (!nmD) nmD = plAliasPick(sfD, nmRowCover(plLib), plLib.title);   // 1.7.6：没网也能按字形挑
            if (nmD) plLib.title = nmD;
          } catch (eNmD) { }
          var durLib = 0;
          for (var di = 0; di < tracks.length; di++) {
            var dm2 = tracks[di].attributes && tracks[di].attributes.durationInMillis;
            if (dm2) durLib += dm2;
          }
          if (durLib) plLib.durationMs = durLib;
          // 1.7.3：资料库歌单只标「已收藏」（isSubscribed），isLiked 只留给真正的「喜爱歌曲」。
          // 以前这里按 playlistLiked 一律写 true，宿主把每个资料库歌单都当成「我喜欢」，
          // 收藏星因此被禁用（灰、点了没反应），「我喜欢」也可能认错歌单。
          var favLibId = '';
          try { var fiLib = await favoritePlaylist(); favLibId = (fiLib && fiLib.id) || ''; } catch (e) { }
          try { plLib.isLiked = isFavLibraryRow(id, plLib.title, favLibId); } catch (e) { }
          try { await libTracksLock(tracks); } catch (eLk2) { }
          var songsLib = tracks.map(song);
          // 星和歌手 id 写的是不同字段，一起等就行（各一次往返，不再叠加）
          await Promise.all([markLiked(songsLib, fav), hydrateArtistIds(songsLib)]);
          var likedLibOut = plLib.isLiked === true;
          var ownedLibOut = !!((plLib.data && plLib.data.canEdit) || false);
          // 1.7.4：这个 p. 歌单还不在资料库里（刚被取消收藏）就不能再报「已收藏」，
          // 否则宿主把它画成实心星，用户以为取消没生效。以服务器/索引的实时状态为准。
          var inLib = libFresh;
          if (!inLib) {
            try {
              var ixLib = idx || await libraryPlaylistIndex(true);
              inLib = !!(ixLib && (ixLib.byId[id] || (ixLib.byIdCat && ixLib.byIdCat[id])));
            } catch (e) { }
          }
          plLib.isSubscribed = inLib;
          plLib.isOwned = ownedLibOut;
          // 顺手洗掉旧版本误写的 _liked，下一次渲染星就恢复可点
          plLib.data = plLib.data || {};
          plLib.data._liked = likedLibOut;
          return {
            playlist: plLib,
            songs: songsLib,
            isLiked: likedLibOut,
            isSubscribed: inLib,
            isOwned: ownedLibOut,
          };
        },

        async getAlbumDetail(al) {
          // 资料库专辑是 l.xxx，目录专辑是纯数字，两个端点不能混着问
          var id = keyOf(al);
          // 5.5.1：名字兜底 id（am-al:专辑名␁艺人名）—— 先按名字在目录里认真身，
          // 认到就换成真 id 走正常流程；认不到就按名字搜歌拼一页（封面可点、
          // 专辑里的歌能听），绝不把「点了没反应」留给用户。
          var sParts = synthAlbumParts(id);
          if (sParts) {
            var fallbackId = id;
            var realAlbId = '';
            try {
              realAlbId = await resolveAlbumIdByName(sParts.name, sParts.artist || String((al && al.artistName) || ''));
            } catch (eRA) { realAlbId = ''; }
            if (realAlbId) {
              id = realAlbId;
            } else {
              var fbAlb = await albumFallbackPage(sParts.name, sParts.artist || String((al && al.artistName) || ''), fallbackId);
              if (fbAlb) return fbAlb;
              throw coda.sources.error('unsupported', '这张专辑在当前地区不可用');
            }
          }
          if (!id) throw coda.sources.error('unsupported', '缺少专辑 id');
          var isLib = id.indexOf('l.') === 0;
          var json;
          try {
            json = isLib
              ? await api('/v1/me/library/albums/' + id, { query: { include: 'catalog,tracks' } })
              : await catalogFetch('albums', id, { include: 'tracks' }, libSfChain());
          } catch (e) {
            // 各店面都 404 = 这张专辑在账号地区拿不到，不是网络故障
            if (e && /404/.test(String(e.message))) {
              throw coda.sources.error('unsupported', '这张专辑在当前地区不可用');
            }
            throw e;
          }
          var item = dataList(json)[0];
          if (!item) throw coda.sources.error('unsupported', '这张专辑在当前地区不可用');
          // 资料库侧的专辑只有封面/曲目，发行日期、版权、风格、碟号都在目录侧；
          // 拿 relationships.catalog 的 id 再问一次目录详情，原版那张信息表才填得满。
          var rich = item;
          var relCat = item.relationships && item.relationships.catalog && item.relationships.catalog.data;
          if (isLib && relCat && relCat[0] && relCat[0].id) {
            try {
              var cj = await catalogFetch('albums', String(relCat[0].id), { include: 'tracks' }, libSfChain());
              var cit = dataList(cj)[0];
              if (cit) rich = cit;
            } catch (e2) { /* 目录侧拿不到就用资料库那份，别整页报错 */ }
          }
          var tracksRel = (rich.relationships && rich.relationships.tracks) ||
            (item.relationships && item.relationships.tracks) || {};
          var tracks = tracksRel.data || [];
          try { await libTracksLock(tracks); } catch (eLk3) { }
          var songsOut = tracks.map(song);
          // 1.5.7：歌手 id 补全与「已加入资料库」的判定互不依赖，一起等；
          // 资料库专辑本来就在资料库里，直接算已收藏——省掉一次整份专辑索引（真机 1.0~1.4 秒）。
          var pLiked = isLib
            ? Promise.resolve(true)
            : albumInLibrary({ id: id }).catch(function () { return false; });
          await Promise.all([hydrateArtistIds(songsOut), pLiked]);
          // 原版按碟号 → 轨号排，多碟专辑不会把 Disc 2 插到 Disc 1 中间
          songsOut.sort(function (x, y) {
            var dx = (x.data && x.data.discNumber) || 1, dy = (y.data && y.data.discNumber) || 1;
            if (dx !== dy) return dx - dy;
            return ((x.data && x.data.trackNumber) || 0) - ((y.data && y.data.trackNumber) || 0);
          });
          var out = album(rich);
          if (isLib) out.id = id;            // 宿主拿资料库 id 回来收藏/取消
          out.trackCount = tracks.length || out.trackCount;
          // 5.2.8：专辑详情里的曲目关系同样不带 albums，宿主拿到的专辑 id 是 0，
          // 从这些曲目进播放页后点封面回不到专辑页。这一页的专辑 id 是确定的，直接补齐。
          for (var iAlb = 0; iAlb < songsOut.length; iAlb++) albumFillSong(songsOut[iAlb], id, out.title || out.name);
          try { out.isLiked = await pLiked; } catch (e3) { }
          return { album: out, songs: songsOut };
        },

        async getArtistDetail(ar) {
          var tArt0 = Date.now();
          var id = keyOf(ar);
          var arName = String((ar && (ar.name || (ar.data && (ar.data.name || ar.data.artistName)))) || '').trim();
          // 1.6.1：r.xxx 这类资料库 id 在目录里查不到，先按名字换回目录 id，
          // 别拿它把七个区服挨个试一遍 404（真机感受就是点了要愣两秒）。
          if (id && !catalogArtistId(id)) {
            // 5.5.1：名字兜底 id（am-an:名字）→ 把名字捞出来，走下面「按名字认 id」
            var sArtName = synthArtistName(id);
            var sFirst5 = '';
            if (sArtName && !arName) arName = sArtName;
            // 5.5.3：合名兜底 id（am-an:林俊杰 & A-Lin、am-an:薛之谦 & 张靓颖）取**第一个歌手**
            // 认真 id 打开。旧版队列里那一行是装包前冻结的快照（宿主不改写队列里的 Track），
            // 名字永远是整串；以前拿整串去搜歌会拼出一页「谁都不是」的混合结果，
            // 现在至少落到第一位歌手本人页。
            if (sArtName) {
              var sParts5 = splitArtistNames(sArtName);
              if (sParts5.length > 1) {
                var first5 = '';
                try { first5 = await resolveArtistIdByName(sParts5[0]); } catch (eF5) { first5 = ''; }
                if (!first5) {
                  try {
                    var h5 = await findCatalogArtistByName(sParts5[0]);
                    if (h5 && h5.id) first5 = String(h5.id);
                  } catch (eH5) { /* 认不出就走原兜底 */ }
                }
                if (first5) {
                  sFirst5 = first5;
                  arName = sParts5[0];
                  try {
                    lgWarn('AM 艺人页：合名「' + sArtName + '」→ 按第一位歌手「' + sParts5[0] + '」打开');
                  } catch (eLg5) { }
                }
              }
            }
            id = sFirst5;
          }
          // 1.6.1：宿主偶尔只传来名字（列表里 id 没补上），以前直接「缺少艺人 id」判失败，
          // 表现就是点歌手名没反应。这里先按名字把 id 找回来。
          if (!id && arName) {
            try { id = await resolveArtistIdByName(arName); } catch (eN) { id = ''; }
          }
          // 5.5.1：名字反查 + 记忆都没认出来时，再直接问一次目录里有没有同名艺人，
          // 认到就用真 id（这一步以前没有，名字 id 到这就成了死路）。
          if (!id && arName) {
            try {
              var hitArt = await findCatalogArtistByName(arName);
              if (hitArt && hitArt.id) id = String(hitArt.id);
            } catch (eHit) { /* 认不出就走下面的兜底页 */ }
          }
          if (!id) {
            // 5.5.1：目录里确实没有这个艺人 → 按名字搜歌拼一页，别给用户一个死页面
            var fbArt = null;
            try { fbArt = await artistFallbackPage(arName); } catch (eFb) { fbArt = null; }
            if (fbArt) return fbArt;
            try { lgWarn('AM 艺人页：没有可用的艺人 id（名字：' + (arName || '空') + '）'); } catch (eL3) { }
            // 5.5.1：名字都在目录里搜不到作品时，报「搜不到」而不是「缺少艺人 id」——
            // 后者对用户是黑话，也看不出到底是哪一步断了
            throw coda.sources.error('unsupported', arName ? ('这个艺人在当前地区搜不到任何作品：' + arName) : '缺少艺人 id');
          }
          var json;
          try {
            // 艺人资源默认只带 albums 关系，songs 要显式 include，否则艺人页一首歌都没有
            // 5.1.6：extend=editorialArtwork 才返回官方字标（透明底 PNG）
            json = await catalogFetch('artists', id, { include: 'songs,albums', extend: 'editorialArtwork' });
          } catch (e) {
            lgWarn('AM 艺人页：' + id + ' 取详情失败 ' + (e && e.message));
            if (e && /404/.test(String(e.message))) {
              throw coda.sources.error('unsupported', '这个艺人在当前地区不可用');
            }
            throw e;
          }
          var item = dataList(json)[0];
          if (!item && arName) {
            // 这个 id 在哪个区都没有条目 → 按名字重新找一次，找到别的 id 就用它
            var alt = '';
            try { alt = await resolveArtistIdByName(arName); } catch (eA) { alt = ''; }
            if (alt && alt !== id) {
              try {
                var json2 = await catalogFetch('artists', alt, { include: 'songs,albums' });
                var item2 = dataList(json2)[0];
                if (item2) { id = alt; item = item2; }
              } catch (eA2) { /* 还是不行就按空处理 */ }
            }
          }
          if (!item) {
            lgWarn('AM 艺人页：' + id + (arName ? '（' + arName + '）' : '') + ' 在当前地区与美区都不可用');
            throw coda.sources.error('unsupported', '这个艺人在当前地区不可用');
          }
          try {
            lgWarn('AM 艺人页：' + id + ' ' + ((item.attributes && item.attributes.name) || arName) + ' 打开正常 · ' + (Date.now() - tArt0) + 'ms' +
              (item.relationships && item.relationships.songs ? '（含歌曲关系）' : '（无歌曲关系）'));
          } catch (eL) { }
          var tracks = item.relationships && item.relationships.songs && item.relationships.songs.data || [];
          if (!tracks.length) {
            // 老接口忽略 include 的情况，退一步单独问一次歌曲列表
            try {
              tracks = await artistSongs(id, 50, 0);
            } catch (e2) { /* 真的没有就空着 */ }
          }
          if (!tracks.length && arName) {
            // 艺人页一首歌都没有等于白开一页：按名字搜一批他的歌顶上
            try {
              var sjson = await api('/v1/catalog/' + (await storefront()) + '/search', {
                quiet: true,
                query: { term: arName, types: 'songs', limit: '25' },
              });
              var srows = (sjson.results && sjson.results.songs && sjson.results.songs.data) || [];
              var wantName = relayToSimplified(arName);
              var mine = srows.filter(function (r0) {
                var an = String((r0.attributes && r0.attributes.artistName) || '');
                return an && relayToSimplified(an).indexOf(wantName) >= 0;
              });
              tracks = mine.length ? mine : srows;
            } catch (eS2) { /* 搜不到就算了 */ }
          }
          // 5.2.2：字标兜底（Apple 偶尔不回 editorialArtwork，缺了整页没字标）
          try { await artLogoEnsure(id, item); } catch (eLGe) { }
          var out = artist(item);
          // 1.5.6：艺人关注已整体移除，艺人页不再报关注态
          var albumsRel = item.relationships && item.relationships.albums && item.relationships.albums.data || [];
          if (albumsRel.length) {
            out.albumCount = albumsRel.length;
            out.data = out.data || {};
            out.data.albumCount = albumsRel.length;
          }
          // 热门歌曲：详情里的 songs 关系就是热度序，原版也是这么排的
          // 4.9.5：顺手把「全部歌曲」第一页在后台取好——艺人页进得去的人九成会点进去，
          // 等用户滑到那里时这一页已经在缓存里（并发发出，不占这一页的等待时间）。
          if (tracks.length >= 10) {
            try { artistSongs(id, 20, 0).catch(function () { return []; }); } catch (ePf) { }
          }
          try { lgWarn('AM 艺人页字标：' + (out.name || id) + (out.logoUrl ? (' 带字标 · 照片地址' + (out.coverUrl.indexOf('coda-logo') >= 0 ? '含字标参数' : '缺字标参数')) : ' 无字标（这个艺人没有官方字标）')); } catch (eLg3) { }
          return { artist: out, songs: (await hydrateArtistIds(tracks.slice(0, 20).map(song))) };
        },

        /** 艺人页「全部歌曲」的分页入口（详情里的 songs 关系只带一页） */
        async getArtistTracks(ar, limit, offset) {
          var id = catalogArtistId(keyOf(ar));
          if (!id) {
            var nmT = String((ar && ((ar.attributes && ar.attributes.name) || ar.name || (ar.data && ar.data.name))) || '');
            if (nmT) { try { id = await resolveArtistIdByName(nmT); } catch (eT) { id = ''; } }
          }
          if (!id) return { items: [], hasMore: false };
          limit = numOr(limit, 50);
          var start = numOr(offset, 0);
          try {
            var rows = await artistSongs(id, limit, start);
            // 5.0.4：外区艺人页同样是当地写法（us 的周杰伦页一首中文歌都没有），
            // 先套已学国区名、再后台批量补，顺序和多首列举一致。
            try { await zhFillNow(rows, 360); } catch (eZAN) { }
            try { zhApplyRowNames(rows); } catch (eZA) { }
            var itemsA = await hydrateArtistIds(rows.map(song));
            try { zhFillBackfill(zhMissIsrcs(rows)); } catch (eZAB) { }
            return { items: itemsA, hasMore: rows.length >= limit };
          } catch (e) {
            return { items: [], hasMore: false };
          }
        },

        async getArtistAlbums(ar, limit, offset) {
          var rawIdA = keyOf(ar);
          var id = catalogArtistId(rawIdA);
          var nmA = String((ar && ((ar.attributes && ar.attributes.name) || ar.name || (ar.data && ar.data.name))) || '');
          // 5.5.1：名字兜底 id 或「id 认不出」时都先拿名字认一次
          if (!id) {
            var sNmA = synthArtistName(rawIdA);
            if (sNmA && !nmA) nmA = sNmA;
          }
          if (!id && nmA) { try { id = await resolveArtistIdByName(nmA); } catch (eA3) { id = ''; } }
          if (!id && nmA) {
            try {
              var hitA = await findCatalogArtistByName(nmA);
              if (hitA && hitA.id) id = String(hitA.id);
            } catch (eA4) { /* 下面走按名字搜专辑 */ }
          }
          if (!id && !nmA) return { items: [], hasMore: false };
          limit = numOr(limit, 50);
          if (!id) {
            // 5.5.1：艺人真身认不出来 → 按艺人名搜专辑顶上，艺人页不再是空的白板
            var outA = [];
            try {
              var sfA = await storefront();
              var jA = await api('/v1/catalog/' + sfA + '/search', {
                quiet: true, timeout: 2500,
                query: { term: nmA, types: 'albums', limit: String(limit) },
              });
              var rowsA = (jA.results && jA.results.albums && jA.results.albums.data) || [];
              var wantA = relayToSimplified(nmA);
              outA = rowsA.filter(function (r) {
                var an = relayToSimplified((r.attributes && r.attributes.artistName) || '');
                return !wantA || (an && an.indexOf(wantA) >= 0);
              }).map(album);
            } catch (eA5) { outA = []; }
            outA.sort(function (x, y) { return (y.releaseDate || 0) - (x.releaseDate || 0); });
            return { items: outA, hasMore: false };
          }
          var json = await catalogFetch('artists/' + id + '/albums', '', {
            limit: String(limit), offset: String(numOr(offset, 0)),
          });
          var rows = dataList(json).map(album);
          // 原版艺人页的专辑区按发行时间倒序（新专辑在前），接口默认按热度
          rows.sort(function (x, y) { return (y.releaseDate || 0) - (x.releaseDate || 0); });
          return { items: rows, hasMore: rows.length >= limit };
        },

        /** 艺人关注已移除（1.5.6）：固定返回 false，宿主不画关注按钮 */
        async isArtistFollowed(ar) { return false; },

        /**
         * 「相似歌曲」：Apple 没有 similar 端点（/songs/{id}/similar-songs 一律 400），
         * 所以按原版「接下来播放」的实际顺序合成一份：同专辑其余曲 → 同艺人热门 →
         * 店面热歌榜兜底。宿主拿它铺自动播放和「接下来播放」，空列表会让播放到一半就停。
         */
        async getSimilarSongs(item, limit) {
          limit = numOr(limit, 25);
          var id = keyOf(item) || '';
          var cat = /^\d+$/.test(id) ? id : ((item && item.data && item.data.catalogId) || '');
          if (!cat && /^i\./.test(id)) {
            try { cat = await libraryCatalogId(id); } catch (e) { cat = ''; }
          }
          if (!cat) throw coda.sources.error('unsupported', '缺少曲目 id');
          var seen = {};
          seen[String(cat)] = 1;
          var out = [];
          var take = function (rows) {
            (rows || []).forEach(function (row) {
              if (out.length >= limit) return;
              var one = song(row);
              if (!one || !one.id || seen[one.id]) return;
              seen[one.id] = 1;
              out.push(one);
            });
          };
          // 先问一次本曲，拿到艺人 id 和专辑 id（两个关系都要显式 include）
          var rel = null;
          try {
            var self = await catalogFetch('songs', cat, { include: 'artists,albums' });
            rel = dataList(self)[0] || null;
          } catch (e) { rel = null; }
          var relOf = function (name) {
            var r = rel && rel.relationships && rel.relationships[name];
            return (r && r.data) || [];
          };
          var albumId = relOf('albums')[0] && relOf('albums')[0].id;
          var artistId = relOf('artists')[0] && relOf('artists')[0].id;
          // 1. 同专辑其余曲：同一张碟里换歌，听感最接近原版的「继续放」
          if (albumId) {
            try {
              var aj = await catalogFetch('albums', String(albumId), { include: 'tracks' });
              var atr = dataList(aj)[0];
              take((atr && atr.relationships && atr.relationships.tracks && atr.relationships.tracks.data) || []);
            } catch (e) { /* 拿不到就往下走 */ }
          }
          // 2. 同艺人热门：艺人详情里的 songs 关系就是热度序
          if (out.length < limit && artistId) {
            try {
              take(await artistSongs(artistId, Math.min(limit, 40), 0));
            } catch (e) { /* 同上 */ }
          }
          // 3. 店面热歌榜兜底：冷门曲目没有同艺人可放时，至少别让队列断掉
          if (out.length < limit) {
            try {
              var cj = await catalogFetch('charts', '', { types: 'songs', limit: String(limit) });
              var chart = cj && cj.results && cj.results.songs && cj.results.songs[0];
              take((chart && chart.data) || []);
            } catch (e) { /* 空就空，交给宿主 */ }
          }
          return await hydrateArtistIds(out.slice(0, limit));
        },
      },

      'mutations@1': {
        async likeSong(s, liked) {
          var id = keyOf(s);
          if (!id) throw coda.sources.error('unsupported', '缺少曲目 id');
          // 3.1.0：上次限流/断网没写成的那些，趁这次点星一起补
          try { if (favDeferCount()) favDeferSchedule(800); } catch (eK) { }
          var cat = (s && s.data && s.data.catalogId) || '';
          if (!/^\d+$/.test(cat)) cat = '';
          // 先走 Apple 自己的评分接口：PUT /v1/me/ratings/songs/{资料库 id}，
          // 它才是「喜欢」的正主，Apple Music App 里的星星和「喜爱歌曲」歌单都跟着它变。
          // 资料库 id 有三种形态：i.xxx、长负数（老 iTunes 曲目）、以及由目录 id 换回来的。
          // 资料库 id 优先（i.xxx、长负数）；目录 id 也留作候选——
          // 真机日志里 rating=null 就是一次评分都没试，白丢掉一条可能的路。
          // 目录 id 是唯一被真机验证过的写法（资料库曲目也吃它），必须排第一。
          // 资料库 id（i.xxx / 长负数）反过来会回 400，只在没有目录 id 时才兜底试。
          // 1.4.8：一次只认一个写入口，三级兜底。
          //  ① PUT/DELETE /v1/me/ratings/songs/<目录id>：这是 AM 原版星标本身，实测
          //     0.7 秒进「喜爱歌曲」、0.9 秒移出，最快也最正。
          //  ② /v1/me/favorites：Apple 网页端现在点的就是这个，和①读写同一份状态，
          //     ①被网关挡住（实测偶发 502）时顶上。
          //  ③ 老歌单写入：只为极老的账号留。
          var likedNow = !!liked;
          // 3.1.0：这只录音的 isrc / 指纹只算一次，写成功后直接打进收藏集合，
          // 换区时靠它认回本区的 id，宿主重问也不用再去重拉一遍。
          var sIsrc = '';
          var sFp = '';
          try { sIsrc = localSongIsrc(s) || ''; } catch (e) { sIsrc = ''; }
          if (!sIsrc) { try { sFp = localSongFp(s) || ''; } catch (e) { sFp = ''; } }
          var wcat = '';
          try { wcat = await catalogIdFor(s); } catch (e) { wcat = ''; }
          // 1.7.0：已知这只录音在当前区服的 id 时直接用它。否则取消收藏会打在
          // 别区 id 上，Apple 回 404 被当成「本来就没收藏」——本地星灭了，
          // 云端其实还留着，下次刷新又亮回来。
          try {
            var isNow = sIsrc || localSongIsrc(s);
            var mappedCat = isNow ? isrcCatFor(isNow, sfNowSync()) : '';
            if (mappedCat && mappedCat !== wcat) { wcat = mappedCat; }
          } catch (e) { }
          // 3.7.1：账号区服 ≠ 内容区（真机：内容区港区 / 账号国区）时，收藏必须写在
          // **账号区服**的同一录音 id 上。favorites / ratings 都是账号资源：拿别区 id 写
          // favorites 必回 404，写评分则只落在别区、进不了账号的「喜爱歌曲」，
          // 表现就是点了星、过一会儿又灭。
          var acctSfNow = '';
          var favLocalOnly = false;
          try {
            var _acct = await meStorefront();
            acctSfNow = (_acct && _acct.id) || '';
            var sfNowHere = sfNowSync();
            var isrcForAcct = sIsrc || localSongIsrc(s);
            if (acctSfNow && sfNowHere && acctSfNow !== sfNowHere && isrcForAcct) {
              var acctCat = isrcCatFor(isrcForAcct, acctSfNow);
              var askOk = true;
              if (!acctCat) {
                try { await isrcCatResolveBatch([isrcForAcct], acctSfNow); }
                catch (eQ) { askOk = !!(eQ && /HTTP (400|401|403|429|5\d\d)/.test(String((eQ && eQ.message) || ''))); }
                acctCat = isrcCatFor(isrcForAcct, acctSfNow);
              }
              if (acctCat) {
                if (acctCat !== wcat) {
                  coda.log.info('AM 收藏：内容区 ' + sfNowHere + ' / 账号区 ' + acctSfNow +
                    '，改写账号区目录 id ' + (wcat || '-') + ' → ' + acctCat);
                  wcat = acctCat;
                }
              } else if (askOk) {
                // 查过了、账号区确实没有这只录音（别区独家上架）：写也写不进账号的
                // 「喜爱歌曲」，只能本机保存，否则就是点了亮、几十秒后自己灭。
                favLocalOnly = true;
              }
            }
          } catch (eAcct) { }
          if (favLocalOnly) {
            var lc = cat || wcat;
            if (likedNow) {
              pendingRemember(id, cat, s); unlikedForget(id, cat);
              pendingMarkLocal(lc);
              try { localSongSet(s, true, { keepForever: true }); } catch (eLS1) { }
              lgWarn('AM 收藏：' + lc + ' 账号区（' + acctSfNow + '）没有这只录音，只保存在本机');
            } else {
              pendingForget(id, cat); pendingLocalClear(lc);
              try { localSongSet(s, false); } catch (eLS2) { }
              lgWarn('AM 收藏：已取消本机收藏 ' + lc);
            }
            return;
          }
          var firstErr = null;
          if (wcat) {
            var done = false;
            var viaRatings = false;
            var winfo = {};
            // 3.1.0：这个账号的评分写入口已经确认关掉（Apple 回 "Ratings not allowed…"），
            // 就别每次点星都白花一跳再撞一次 400，直接走 favorites。
            if (ratingsClosed()) {
              // 跳过①
            } else {
              try { await ratingsWrite(wcat, likedNow, winfo); done = true; viaRatings = true; }
              catch (e) {
                firstErr = e;
                lgWarn('AM 收藏：评分写入失败 ' + wcat + ' ' + (e && e.message) +
                  ((e && e.body) ? ' ' + e.body : '') + '，改走 favorites');
                if (ratingsVerdict(e) === 'closed') ratingsClose();
              }
            }
            if (!done) {
              try { await favoritesWrite(wcat, likedNow, winfo); done = true; }
              catch (e) {
                firstErr = e;
                lgWarn('AM 收藏：favorites 写入失败 ' + wcat + ' ' + (e && e.message) + ' ' + ((e && e.body) || ''));
              }
            }
            if (done) {
              if (likedNow) { pendingRemember(id, cat, s); unlikedForget(id, cat); watchRemember(id, cat, s); }
              else { pendingForget(id, cat); unlikedRemember(id, cat); watchForget(id, cat); }
              afterLikeWrite(likedNow, wcat, sIsrc, sFp);
              // 3.7.1：本地库立刻留底。跨区收藏时服务器列表回读会慢/回退，本地先记上，
              // 刷新时星不会灭（等服务器状态真回来再由集合同步覆盖）。
              try { localSongSet(s, likedNow); } catch (eLS) { }
              // 1.4.9：评分写成功后补写一发 favorites。实测 AM 原版 App 的「喜爱」列是跟着
              // favorites 变更刷新同步的，只写评分时原版 App 会十几分钟都不变；补这一发后
              // 约 1 分钟原版 App 就跟着变，两边不再各显示一套。
              // 3.7.1：跨区账号里这一发常常回 404（接口只认账号区服的 id），属于预期，
              // 走 tolerant 不刷警告——评分已经落地，星标是稳的。
              if (viaRatings) {
                var syncInfo = { tolerant: true };
                favoritesWrite(wcat, likedNow, syncInfo).then(function () {
                  coda.log.info('AM 收藏：favorites 已同步 ' + wcat + (likedNow ? ' 加' : ' 取消'));
                }).catch(function (e) {
                  lgWarn('AM 收藏：favorites 没同步上 ' + wcat + ' ' + ((e && e.message) || ''));
                });
              }
              // 服务器已经收下（200/204），就别再拿回读压着宿主等——一次 /tracks 在
              // 国内网络要 1 秒上下，等完星才亮，手感很差。直接按写入结果返回，
              // 后台再盯 1.6 秒（3.1.0 从 2.4 秒收短：能确认的 1 秒内就确认了）。
              favoriteConfirmedGuard(id, wcat, likedNow, 1600);
              return;
            }
          }
          // 3.1.0：写入口本身就已经是限流/断网了，后面几级兜底只会同样失败，
          // 别再把整条链走一遍（每次都要多等好几个重试退避），直接按「稍后补写」处理。
          if (likeTransient(firstErr)) {
            if (likedNow) { pendingRemember(id, cat, s); unlikedForget(id, cat); watchRemember(id, cat, s); }
            else { pendingForget(id, cat); unlikedRemember(id, cat); watchForget(id, cat); }
            afterLikeWrite(likedNow, wcat, sIsrc, sFp);
            favDeferAdd(wcat, likedNow, sIsrc, sFp);
            return;
          }
          // 1.7.0：写入被「不认识这只 id」挡下时（换区后最常见），按 isrc 在当前区服
          // 认回本区的目录 id 再写一次。不是 id 问题（网络 502 之类）就跳过，不多发请求。
          var why = String((firstErr && (firstErr.body || firstErr.message)) || '') + ' ' +
            String((firstErr && firstErr.code) || '');
          var idMismatch = (winfo && winfo.missing) || !firstErr ||
            /404|40000|40004|not.?found|not.?of.?type|invalid|不存在|找不到/i.test(why);
          if (idMismatch) {
            var altCat = '';
            try { altCat = await catalogIdCrossRegion(s, wcat); } catch (e) { altCat = ''; }
            if (altCat && altCat !== wcat) {
              var done2 = false, viaR2 = false;
              if (!ratingsClosed()) {
                try { await ratingsWrite(altCat, likedNow); done2 = true; viaR2 = true; }
                catch (e) { coda.log.info('AM 收藏：换算成 ' + altCat + ' 后评分仍失败 ' + (e && e.message)); }
              }
              if (!done2) {
                try { await favoritesWrite(altCat, likedNow); done2 = true; } catch (e) { }
              }
              if (done2) {
                try { catIdRemember(id, altCat); } catch (e) { }
                lgWarn('AM 收藏：目录 id 跨区换算 ' + (wcat || '-') + ' → ' + altCat + '（当前区服）已写入');
                if (likedNow) { pendingRemember(id, altCat, s); unlikedForget(id, altCat); watchRemember(id, altCat, s); }
                else { pendingForget(id, altCat); unlikedRemember(id, altCat); watchForget(id, altCat); }
                afterLikeWrite(likedNow, altCat, sIsrc, sFp);
                // 这里不再补一发 favorites：发出去就不管了的话，用户紧接着取消时
                // 那发 POST 会晚到、把刚取消掉的又加回去（实测就是这么复现的）。
                favoriteConfirmedGuard(id, altCat, likedNow, 1600);
                return;
              }
            }
          }
          var cands = [];
          if (cat) cands.push(cat);
          if (/^\d+$/.test(id) && cands.indexOf(id) < 0) cands.push(id);
          if (!cands.length) {
            if (/^i\./.test(id) || /^-\d+$/.test(id)) cands.push(id);
            var sid = await libraryIdBySearch(s);
            if (sid && cands.indexOf(sid) < 0) cands.unshift(sid);
          }
          var ratingErr = null;
          for (var r = 0; r < cands.length; r++) {
            try {
              await rateSong(cands[r], !!liked);
              // 1.3.5 回读校验：服务器说没变（或被别的设备写回去了）就再写一次，并把结果写进日志
              var state = await ratingNow(cands[r]);
              if (state !== null && state !== !!liked) {
                try {
                  await rateSong(cands[r], !!liked);
                  state = await ratingNow(cands[r]);
                } catch (e2) { /* 重试也失败就照实报 */ }
              }
              if (liked) { pendingRemember(id, cat, s); unlikedForget(id, cat); watchRemember(id, cat, s); }
              else { pendingForget(id, cat); unlikedRemember(id, cat); watchForget(id, cat); }
              var verdict = state === null ? '未回读' : (state === !!liked ? '服务器已确认' : '服务器未变');
              lgWarn('AM 收藏：rating ' + (liked ? 'like ' : 'unlike ') + cands[r] + ' · ' + verdict);
              afterLikeWrite(!!liked, cands[r], sIsrc, sFp);
              return;
            } catch (e) {
              ratingErr = e;
              lgWarn('AM 收藏：rating 失败 ' + cands[r] + ' ' + (e && String(e.message)));
            }
          }
          // 评分走不通才退回「喜爱歌曲」歌单；两条都不行就老老实实报错。
          try {
            if (liked) { pendingRemember(id, cat, s); unlikedForget(id, cat); watchRemember(id, cat, s); }
            else { pendingForget(id, cat); unlikedRemember(id, cat); watchForget(id, cat); }
            await favoriteWrite(id, !!liked, cat);
            afterLikeWrite(!!liked, wcat || cat, sIsrc, sFp);
            return;
          } catch (e) {
            coda.log.error('AM 收藏失败 id=' + id + ' cat=' + (cat || '-') +
              ' rating=' + (ratingErr && String(ratingErr.message)) + ' 歌单=' + (e && String(e.message)));
            // 3.1.0：网络抖动 / 429 / 5xx 这类「过一会儿再来一次就行」的失败，不再把错误
            // 甩给宿主（宿主一点星就弹「收藏失败」、星还被回滚，用户只能再点一次）。
            // 用户的意图先记在本地，星立刻按意图亮，等冷却结束或下次点星时补写。
            if (likeTransient(e) || likeTransient(firstErr)) {
              if (liked) { pendingRemember(id, cat, s); unlikedForget(id, cat); watchRemember(id, cat, s); }
              else { pendingForget(id, cat); unlikedRemember(id, cat); watchForget(id, cat); }
              afterLikeWrite(!!liked, wcat || cat, sIsrc, sFp);
              favDeferAdd(wcat || cat, !!liked, sIsrc, sFp);
              return;
            }
          }
          if (!likeDiagDone) {
            likeDiagDone = true;
            try {
              var sf = await apiRaw('/v1/me/storefront');
              var lb = await apiRaw('/v1/me/library/songs', { query: { limit: '1' } });
              var lbt = ''; try { lbt = (await lb.text() || '').slice(0, 200); } catch (e2) {}
              lgWarn('AM 诊断 storefront=' + sf.status + ' library=' + lb.status + ' ' + lbt);
            } catch (e2) { lgWarn('AM 诊断失败 ' + (e2 && e2.message)); }
          }
          throw coda.sources.error('unsupported', '这首歌暂时收藏不了（Apple 拒绝了写入）');
        },

        async createPlaylist(name, isPrivate) {
          var json = await api('/v1/me/library/playlists', {
            method: 'POST',
            body: { attributes: { name: name, isPublic: !isPrivate } },
          });
          var item = dataList(json)[0];
          if (!item) throw coda.sources.error('network', '歌单已创建，但服务器没有返回内容');
          return playlist(item);
        },

        async updatePlaylistTracks(pl, songs, adding) {
          var pid = keyOf(pl);
          if (!pid) throw coda.sources.error('unsupported', '缺少歌单 id');
          var ids = (songs || []).map(keyOf).filter(Boolean);
          if (!ids.length) return;
          if (adding) {
            await api('/v1/me/library/playlists/' + pid + '/tracks', {
              method: 'POST',
              body: {
              data: ids.map(function (id) {
                return { id: id, type: /^i\./.test(id) ? 'library-songs' : 'songs' };
              }),
            },
            });
            return;
          }
          // 移除只能一首一首发 DELETE（Apple 没有批量接口），失败的计数后统一报
          var failed = 0;
          for (var i = 0; i < ids.length; i++) {
            try {
              await api('/v1/me/library/playlists/' + pid + '/tracks/' + ids[i], { method: 'DELETE' });
            } catch (e) {
              failed++;
            }
          }
          if (failed) throw coda.sources.error('network', '有 ' + failed + ' 首没能从歌单移除');
        },

        /** 歌单收藏：加入/移出资料库，写完回读一次确认，日志照实写 */
        async subscribePlaylist(pl, subscribed) {
          var id = keyOf(pl);
          try { lgWarn('AM 歌单收藏：点击 ' + id + ' → ' + (subscribed ? '收藏' : '取消')); } catch (e) { }
          if (!id) throw coda.sources.error('unsupported', '缺少歌单 id');
          var d = (pl && pl.data) || {};
          var libId = id.indexOf('p.') === 0 ? id : '';
          var cat = String(d.catalogId || '');
          if (!cat && id.indexOf('pl.') === 0) cat = id;
          var title = (pl && pl.title) || '';
          if (subscribed) {
            // 1.7.4：重新收藏，之前记的「刚移出」标记要撤掉，否则详情还会报未收藏
            delete plGone[String(id)];
            if (libId) delete plGone[String(libId)];
            if (!cat) {
              // 1.5.4：宿主拿「资料库 id」来收藏是很常见的（取消收藏后卡片还在手上，
              // 它上面的 id 是 p.xxx）。以前这里直接 return，等于把这次点击丢掉——
              // 「国语流行取消收藏后、再点收藏没反应」就是这个静默空操作。
              // 现在必须真的把目录 id 找回来：先翻资料库索引的反向表，再按名字去目录认。
              if (libId) {
                try {
                  var fix = await libraryPlaylistIndex(true);
                  cat = (fix && fix.byIdCat && fix.byIdCat[libId]) || '';
                } catch (e) { /* 索引取不到就走名字 */ }
              }
              if (!cat && title) cat = await catalogPlaylistByTitle(title);
              if (!cat) {
                // 真的没有目录来源：它是系统歌单（喜爱歌曲这类），本来就在库里，无需写入
                countDirty = true;
                lgWarn('AM 歌单收藏：' + id + '「' + title + '」没有目录 id，按已在资料库处理');
                return;
              }
            }
            // 已经在资料库里就别再 POST：Apple 每 POST 一次就建一个副本
            var pre = await libraryPlaylistIndex(true);
            var had = libIdsForCat(pre, cat, title);
            if (had.length) {
              // 已经在资料库、但原版 App 那边可能还没「喜爱」：补打一次 favorites，
              // 让两边的心对齐，资料库本身不用再写（再写会多一个副本）。
              try {
                await api('/v1/me/favorites', { method: 'POST', query: { 'ids[playlists]': cat }, quiet: true });
                lgWarn('AM 歌单收藏：' + cat + ' 已在资料库 ' + had[0] + ' · 补打 favorites 对齐原版');
              } catch (e) {
                lgWarn('AM 歌单收藏：' + cat + ' 已在资料库 ' + had[0] + ' · 跳过写入');
              }
              // 1.6.6：这里以前只补打 favorites 就 return，而这个账号的 favorites 是「200 但没落地」，
              // 结果歌单明明在资料库、星却一直是空心 —— 就是用户说的「点不了收藏」。
              // 现在把「资料库 id ↔ 目录 id」记死，并把乐观标记打上，界面立刻点亮。
              plMapLearn(had[0], cat);
              plLikedRemember(cat);
              plPendingRemember(cat);
              // 历史重复写入留下的同名副本，顺手收掉（原版 App 里那两个同名歌单就是它）
              if (had.length > 1) plDedupe(cat, pre);
              countDirty = true;
              return;
            }
            // 刚提交过、等 Apple 刷新：直接当成功，别再写一次
            if (plLikedFresh(cat)) {
              countDirty = true;
              lgWarn('AM 歌单收藏：' + cat + ' 已提交，等 Apple 刷新列表');
              return;
            }
            var addRes = null, addErr = null;
            // 1.4.10：先把 favorites 打上。歌曲那边验证过——AM 原版 App 的心只跟 favorites
            // 的变更刷新，只写资料库时原版 App 迟迟不亮；ids[playlists] 的 favorites 同时会把
            // 歌单收进资料库，所以它既是最快的心、也是最快出现在资料库的路径。
            var favDone = false;
            if (cat) {
              try {
                await api('/v1/me/favorites', { method: 'POST', query: { 'ids[playlists]': cat }, quiet: true });
                favDone = true;
                libPlIndex = null; libPlRowsCache = null;
              } catch (e) {
                lgWarn('AM 歌单收藏：favorites 没写进去 ' + cat + ' ' + (e && e.message) + ((e && e.body) ? ' ' + e.body : ''));
              }
            }
            if (favDone) {
              // favorites 一打上就算收藏成功：心立刻亮，资料库/原版 App 的落地交给后台确认，
              // 界面不必等列表刷新（实测 favorites 到列表可见 1~3 秒，等待会把点击拖到 7 秒）。
              plLikedRemember(cat);
              plPendingRemember(cat);
              countDirty = true;
              plBgConfirm(cat, title);
              plDetailForget('pl:' + cat);
              lgWarn('AM 歌单收藏：已收藏 ' + cat + '「' + title + '」· favorites 已同步');
              return;
            }
            // 正确姿势是 POST /v1/me/library?ids[playlists]=<目录id>；
            // POST /v1/me/library/playlists 是「新建歌单」，Apple 会要求 name 而回 40007
            var tries = [
              { body: { data: [{ id: cat, type: 'playlists' }] } },
              { body: null },
            ];
            for (var t = 0; t < tries.length; t++) {
              try {
                var opt = { method: 'POST', query: { 'ids[playlists]': cat } };
                if (tries[t].body) opt.body = tries[t].body;
                addRes = await api('/v1/me/library', opt);
                addErr = null;
                break;
              } catch (e) {
                var eb = String((e && (e.body || e.message)) || '');
                if (/already|duplicate|exists|已存在/i.test(eb)) {
                  // Apple 对重复收藏有时回 400/«already exists»，当成已经收下
                  plMapLearn(libId || '', cat);
                  plLikedRemember(cat);
                  plPendingRemember(cat);
                  countDirty = true;
                  plDetailForget('pl:' + cat);
                  lgWarn('AM 歌单收藏：' + cat + ' Apple 回「已存在」，按已收藏处理');
                  return;
                }
                addErr = e;
                lgWarn('AM 歌单收藏：写入被拒 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
              }
            }
            if (addErr) {
              // 1.6.6：失败要给出能看懂的原因，别让用户反复点（每点一次都可能多一个副本）
              var why = String((addErr && (addErr.body || addErr.message)) || '');
              var msg = '歌单没能加入资料库（Apple 拒绝写入）';
              if (/40015|cloudlibrary|not.*subscrib|subscri/i.test(why)) msg = '当前账号没有资料库权限（未订阅），收藏不了';
              else if (/404|not.?found/i.test(why)) msg = '这个歌单在你账号所在地区不可用，收藏不了';
              else if (/403|forbidden/i.test(why)) msg = 'Apple 拒绝了这次收藏，请稍后再试';
              lgWarn('AM 歌单收藏：' + cat + '「' + title + '」写入失败 ' + why);
              try { coda.ui.toast(msg); } catch (e) { }
              throw coda.sources.error('network', msg);
            }
            // Apple 已经收下，只是资料库列表有延迟：先记乐观标记，列表/详情立刻点亮
            plLikedRemember(cat);
            plPendingRemember(cat);
            var addedRow = dataList(addRes)[0];
            var newId = addedRow && addedRow.id ? String(addedRow.id) : '';
            for (var att = 0; att < 3; att++) {
              var idx = await libraryPlaylistIndex(true);
              var got = libIdsForCat(idx, cat, title);
              if (!got.length && newId) got = [newId];
              if (got.length) {
                idx.byId[got[0]] = 1;
                idx.byCat[cat] = got[0];
                var cl = idx.catList[cat] = idx.catList[cat] || [];
                if (cl.indexOf(got[0]) < 0) cl.push(got[0]);
                plPendingForget(cat);
                plLikedForget(cat);
                countDirty = true;
                plDedupe(cat, idx);
                plDetailForget('pl:' + cat);
                lgWarn('AM 歌单收藏：已加入资料库 ' + cat + ' → ' + got[0] + ' · 服务器已确认');
                return;
              }
              if (att < 2) await sleepMs(700);
            }
            // 三秒内列表还没刷新是常态，不能报错让人再点一次（再点就是副本）
            countDirty = true;
            plDetailForget('pl:' + cat);
            lgWarn('AM 歌单收藏：已提交 ' + cat + '「' + title + '」· 列表刷新后自动显示');
            // 后台复核：Apple 有时几十秒才落库，也可能最终没落。落上了就转正，没落上就撤标记。
            (async function () {
              for (var bi = 0; bi < 6; bi++) {
                await sleepMs(4000);
                try {
                  var bix = await libraryPlaylistIndex(true);
                  var found = libIdsForCat(bix, cat, title);
                  if (found.length) {
                    bix.byCat[cat] = found[0];
                    var bcl = bix.catList[cat] = bix.catList[cat] || [];
                    if (bcl.indexOf(found[0]) < 0) bcl.push(found[0]);
                    plLikedForget(cat);
                    plPendingForget(cat);
                    countDirty = true;
                    lgWarn('AM 歌单收藏：已加入资料库 ' + cat + ' → ' + found[0] + ' · 后台复核通过');
                    return;
                  }
                } catch (e) { /* 网络抖一下就下一轮 */ }
              }
              plLikedForget(cat);
              plPendingForget(cat);
              countDirty = true;
              lgWarn('AM 歌单收藏：Apple 最终没收录 ' + cat + '「' + title + '」· 标记已撤，可重试');
            })();
            return;
          }
          // 取消收藏：目录 id 可能对应多个资料库副本（历史重复写入），一次清干净
          // 1.4.10：favorites 一起撤，否则原版 App 的心还亮着，两边又对不上。
          // 1.5.3：「喜爱歌曲」这类没有目录 id 的系统歌单不能当普通歌单删——宿主卡片菜单
          // 也会给它「取消收藏」，真按资料库 id 删下去就是把整个喜欢集合从账号里摘掉。
          if (!cat) {
            try {
              var gix = await libraryPlaylistIndex(true);
              for (var gi = 0; gi < (gix.list || []).length; gi++) {
                if (gix.list[gi].id === id && gix.list[gi].cat) { cat = gix.list[gi].cat; break; }
              }
              if (!cat && gix.byIdCat && gix.byIdCat[id]) cat = gix.byIdCat[id];
            } catch (e) { }
          }
          // 1.5.4：索引里翻不到就按名字去目录再认一次。删资料库副本是不可逆的，
          // 认到目录 id 才能安全地把 favorites 一起撤掉，而不是当成「系统歌单」拒掉
          // （「国语流行不能取消收藏」的另一半原因就在这里）。
          if (!cat && title) cat = await catalogPlaylistByTitle(title);
          if (!cat) {
            lgWarn('AM 歌单收藏：' + id + '「' + title + '」是系统收藏歌单，不能取消收藏');
            throw coda.sources.error('unsupported', '「' + (title || '这个歌单') + '」是系统收藏歌单，不能取消收藏');
          }
          var favRemoved = false;
          if (cat) {
            try {
              await api('/v1/me/favorites', { method: 'DELETE', query: { 'ids[playlists]': cat }, quiet: true });
              favRemoved = true;
              libPlIndex = null; libPlRowsCache = null;
            } catch (e) {
              if (!/404/.test(String(e && e.message))) {
                lgWarn('AM 歌单收藏：favorites 取消没成 ' + cat + ' ' + (e && e.message));
              }
            }
          }
          // 1.7.4：详情是从 p.xxx 打开的，副本 id 现成，不用再刷一遍整个资料库列表
          var ids = libId ? [libId] : libIdsForCat(await libraryPlaylistIndex(true), cat, title);
          if (!ids.length) {
            // favorites 一撤，Apple 往往就把资料库里那条一起收走了：这时候没有副本是正常结果
            if (favRemoved) {
              plLikedForget(cat);
              plPendingForget(cat);
              countDirty = true;
              plDetailForget('pl:' + cat);
              plDetailForget('p:' + id);
              if (libId) plDetailForget('p:' + libId);
              plMarkGone(id);
              if (libId) plMarkGone(libId);
              // 3.1.3：favorites 撤了、资料库也没副本，就该把本地镜像那一条一起清掉，
              // 否则它会在下一次刷新被「本地收藏补 N 个歌单」又补回来，卡片点不掉。
              try { localPlDropMirror(cat); if (libId) localPlDropMirror(libId); } catch (eD) { }
              lgWarn('AM 歌单收藏：已取消 ' + cat + ' · favorites 已撤，资料库无副本，本地镜像已清');
              return;
            }
            // 乐观标记还新鲜 = 刚提交、列表没刷新：直接撤掉标记当作已取消，别报错
            if (plLikedFresh(cat)) {
              plLikedForget(cat);
              plPendingForget(cat);
              countDirty = true;
              plDetailForget('pl:' + cat);
              plDetailForget('p:' + id);
              if (libId) plDetailForget('p:' + libId);
              plMarkGone(id);
              if (libId) plMarkGone(libId);
              lgWarn('AM 歌单收藏：' + cat + ' 已取消（列表未刷新，稍后核对）');
              // 列表还没刷新时拿不到 p.xxx，后台补删几次，别让 Apple 侧留着这条
              (async function () {
                for (var bi = 0; bi < 4; bi++) {
                  await sleepMs(1500);
                  try {
                    var bix = await libraryPlaylistIndex(true);
                    var found = libIdsForCat(bix, cat, title);
                    if (!found.length) continue;
                    for (var bj = 0; bj < found.length; bj++) {
                      try { await api('/v1/me/library/playlists/' + found[bj], { method: 'DELETE' }); } catch (e2) {}
                    }
                    lgWarn('AM 歌单收藏：' + cat + ' 后台补删 ' + found.join(','));
                    return;
                  } catch (e3) { /* 网络抖一下就下一轮 */ }
                }
              })();
              return;
            }
            throw coda.sources.error('unsupported', '这个歌单还不在资料库里');
          }
          var delFailed = 0;
          for (var k = 0; k < ids.length; k++) {
            try { await api('/v1/me/library/playlists/' + ids[k], { method: 'DELETE' }); }
            catch (e) {
              if (!/404/.test(String(e && e.message))) delFailed++;
              lgWarn('AM 歌单收藏：移出 ' + ids[k] + ' 失败 ' + (e && e.message));
            }
          }
          plPendingForget(cat);
          plLikedForget(cat);
          countDirty = true;
          invalidatePlaylistCaches();
          for (var kf = 0; kf < ids.length; kf++) {
            plMapForget(ids[kf]);
            plDetailForget('p:' + ids[kf]);   // 1.7.4：详情缓存一起作废，星标才能立刻熄
            plMarkGone(ids[kf]);
          }
          if (cat) plDetailForget('pl:' + cat);
          // 3.1.3：移出成功就把本地镜像同步清掉（以前只熄星、不删镜像，
          // 下一轮「本地收藏补」又会把它补成卡片，于是取消收藏永远取消不掉）
          try {
            for (var km = 0; km < ids.length; km++) localPlDropMirror(ids[km]);
            if (cat) localPlDropMirror(cat);
          } catch (eM) { }
          if (!delFailed) {
            // 1.6.6：DELETE 已经回 204 就是 Apple 收下了，界面立刻熄星即可。
            // 以前这里还要回读列表最多 2 秒，取消收藏要等 5 秒才好。
            lgWarn('AM 歌单收藏：已移出资料库 ' + ids.join(',') + ' · 服务器已接受，本地镜像已清');
            return;
          }
          // 有删除失败才需要回读确认，别把失败当成功
          var left = ids.slice();
          for (var att2 = 0; att2 < 3; att2++) {
            var after = await libraryPlaylistIndex(true);
            var still = libIdsForCat(after, cat, title).filter(function (x) { return ids.indexOf(x) >= 0; });
            left = still;
            if (!still.length) break;
            if (att2 < 2) await sleepMs(700);
          }
          if (left.length) throw coda.sources.error('network', '歌单仍在资料库里（Apple 未确认移除）');
          for (var kd = 0; kd < ids.length; kd++) { plDetailForget('p:' + ids[kd]); plMarkGone(ids[kd]); }
          if (cat) plDetailForget('pl:' + cat);
          lgWarn('AM 歌单收藏：已移出资料库 ' + ids.join(',') + ' · 服务器已确认');
        },

        /** 专辑加入资料库。实测唯一吃下的写法是 POST /v1/me/library?ids[albums]=<目录id>
         *  （202 异步受理，真机上通常 2~4 秒才在资料库列表里出现）。
         *  1.5.6：① 同一张专辑连点只发一次 POST——对已入库的专辑再 POST，Apple 会建重复条目；
         *         ② 写成功后轮询索引，让宿主的「已加入资料库」状态尽快跟上，用户不会以为没生效再点一次。 */
        async subscribeAlbum(al, saved) {
          var id = keyOf(al);
          if (!id) throw coda.sources.error('unsupported', '缺少专辑 id');
          var isLib = id.indexOf('l.') === 0;
          var cat = isLib ? relCatalogId(al) : catIdOfAny(al, id);
          if (saved) {
            if (isLib || !cat) {
              if (isLib) return;                    // 本来就在资料库里
              throw coda.sources.error('unsupported', '这张专辑没有目录 id，收藏不了');
            }
            if (albSubBusy[cat]) return albSubBusy[cat];   // 上一笔还没走完，别再 POST 一次
            var job = (async function () {
              var pre = await libraryAlbumMap(true);
              if (pre.byCat[cat]) {                 // 已经收藏过就别再 POST，Apple 会建重复条目
                lgWarn('AM 专辑收藏：' + cat + ' 已在资料库 ' + pre.byCat[cat] + ' · 跳过写入');
                return;
              }
              await api('/v1/me/library', { method: 'POST', query: { 'ids[albums]': cat } });
              libAlbIndex = null; albumRowsCache = null;
              for (var i = 0; i < 4; i++) {         // 等 Apple 把条目放出来，别让页面还显示未收藏
                var post = await libraryAlbumMap(true);
                libAlbIndex = null; albumRowsCache = null;
                if (post.byCat[cat]) break;
                await sleepMs(700);
              }
              lgWarn('AM 专辑收藏：已加入资料库 ' + cat);
            })();
            albSubBusy[cat] = job;
            try { await job; } finally { delete albSubBusy[cat]; }
            return;
          }
          // 取消：删除只认资料库 id（l.xxx），目录 id 先映射过去
          var libId = isLib ? id : '';
          if (!libId && cat) libId = (await libraryAlbumMap(true)).byCat[cat] || '';
          if (!libId) throw coda.sources.error('not-found', '这张专辑不在资料库里');
          var delFailed = false;
          try {
            await api('/v1/me/library/albums/' + libId, { method: 'DELETE' });
          } catch (e) {
            delFailed = true;
          }
          libAlbIndex = null; albumRowsCache = null;
          // 204 只是受理：回读确认，没消失就再敲一次；列表延迟不当失败（与歌单同款判定）
          var left = false;
          for (var k = 0; k < 3; k++) {
            var m = await libraryAlbumMap(true);
            left = Object.prototype.hasOwnProperty.call(m.byId, libId);
            libAlbIndex = null; albumRowsCache = null;
            if (!left) break;
            if (k === 0) {
              try {
                await api('/v1/me/library/albums/' + libId, { method: 'DELETE' });
              } catch (e) {
                delFailed = true;
              }
            }
            await sleepMs(700);
          }
          libAlbIndex = null; albumRowsCache = null;
          if (left && delFailed) throw coda.sources.error('network', '专辑仍在资料库里（Apple 未确认移除）');
          lgWarn('AM 专辑收藏：已移出资料库 ' + libId + (left ? '（列表过期，稍后再看）' : ' · 服务器已确认'));
        },

        /** 专辑是否已在资料库（原版专辑页那个「已加入资料库」勾） */
        async isAlbumSubscribed(al) {
          try { return await albumInLibrary(al); } catch (e) { return false; }
        },

        /** 歌单改名：POST 这个端点是 405，实测 PATCH + attributes.name 才回 204 */
        async renamePlaylist(pl, name) {
          var pid = keyOf(pl);
          if (!pid) throw coda.sources.error('unsupported', '缺少歌单 id');
          var nm = String(name || '').trim();
          if (!nm) throw coda.sources.error('unsupported', '歌单名不能为空');
          if (pid.indexOf('p.') !== 0) throw coda.sources.error('unsupported', '只能改自己资料库里的歌单');
          await api('/v1/me/library/playlists/' + pid, {
            method: 'PATCH',
            body: { attributes: { name: nm } },
          });
          invalidatePlaylistCaches();
          lgWarn('AM 歌单：已改名为「' + nm + '」');
          return playlist({ id: pid, attributes: { name: nm } });
        },

        async deletePlaylist(pl) {
          var pid = keyOf(pl);
          if (!pid) throw coda.sources.error('unsupported', '缺少歌单 id');
          if (pid.indexOf('p.') !== 0) throw coda.sources.error('unsupported', '只能删除自己资料库里的歌单');
          await api('/v1/me/library/playlists/' + pid, { method: 'DELETE' });
          invalidatePlaylistCaches();
          lgWarn('AM 歌单：已删除 ' + pid);
        },
      },
    },
  };
  // 1.4.4：先把上次的分类摆进静态 shelves，宿主首屏就能按分类分行
  // 1.4.5：有落盘分类时立刻刷（毫秒级），只有第一次装、还没有缓存时才等 900ms 让货架回来
  var EXPLORE_WARM_DELAY_MS = 900;
  try {
    var _cachedRows = exploreCacheLoad();
    if (_cachedRows.length) EXPLORE_WARM_DELAY_MS = 120;
    exploreShelfSync([{ id: 'recommended', title: (isHantSf(sfNowSync()) ? hantWord('推荐歌单') : '推荐歌单'), tier: 'recommended' }].concat(_cachedRows));
  } catch (e) { }
  pluginHandle = coda.sources.register(__pluginDef);
  // 1.8.4：启动时把版本写进运行日志，装没装上新包一眼能看出来
  try {
    regionLoad();
    searchCacheLoad();   // 5.6.3：把上次的搜索结果读回来，限流时先顶一阵
    lgWarn('Apple Music 插件 v' + PLUGIN_VERSION + ' 已加载（' + (FORCE_STOREFRONT ? regionLabel(FORCE_STOREFRONT) : (REGION_OVERRIDE ? '内容区 ' + regionLabel(REGION_OVERRIDE) : '跟随账号地区')) + '）');
    // 2.4.25：启动就把解析通道清单取回来（6 小时缓存），别等第一次取流才现等。
    // 2.9.8：改到「宿主空闲」时做——固定 2.5 秒正好撞在首屏和第一首上，七个脚本一起编译
    // 还会顺带打出五条连通性探测。现在空闲优先、最迟 4 秒补上；第一次取流仍然保证已编译。
    try {
      var lxWarmUp = function () { try { lxEnsureBoot(); } catch (eLxW) { } };
      var lxWarmIdle = function () {
        try {
          if (typeof requestIdleCallback === 'function') requestIdleCallback(lxWarmUp, { timeout: 4000 });
          else setTimeout(lxWarmUp, 1200);
        } catch (eIdle) {
          try { setTimeout(lxWarmUp, 1200); } catch (eIdle2) { }
        }
      };
      setTimeout(lxWarmIdle, 2500);
    } catch (eAltWarm) { }
    // 1.0.3：上次切过区的，启动后主动让宿主重取货架/榜单，别等它自己过期
    if (REGION_OVERRIDE && pluginHandle && pluginHandle.changed) {
      setTimeout(function () { try { pluginHandle.changed(); } catch (e) { } }, 1200);
    }
    // 1.4.4：探索页的货架清单是「静态声明 + 抓回来再刷」的。启动后先把分类打包成一手
    // 各自独立的 tier，再让宿主重取一次，首屏就是一个个分类，不用先点「编辑精选」。
    // 探索页的行结构只认静态 shelves：分类表已经在上面的缓存里铺好了。
    // 这里等货架抓完再刷一次，把新分类写回缓存、并让宿主重取内容（首启还没有缓存时靠这一下）。
    setTimeout(function () {
      EXPLORE_CAPS.getShelves().then(function (rows) {
        exploreShelfSync(rows);
        exploreCacheSave(rows);
        try {
          lgWarn('AM 探索：分行 ' + rows.length + ' 个（' + rows.slice(0, 5).map(function (r) { return r.title; }).join(' / ') + '）');
        } catch (e) { }
        if (pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e) { } }
      }).catch(function () { });
    }, EXPLORE_WARM_DELAY_MS);
  } catch (e) { }

  // ===== 1.8.3：本地账与会员状态双向同步 ======================================
  // 需求（按阶段）：
  //   ① 非会员期攒的收藏 → 开通会员后补写进 Apple 原版（favorites 批量 + 歌单入资料库）
  //   ② 会员期每次收藏 / 取消 → 同时记一份本地镜像（过期后不至于一屏全掉）
  //   ③ 会员过期 → 本地镜像顶上，收藏照旧显示，歌单重新带「（本地）」标识
  var localMigrateInFlight = false;

  function localMigrateKey() {
    var c = currentCred() || {};
    return 'am-migrated:' + String(c.userid || 'anon');
  }
  function localMigrated() {
    try { var v = coda.storage.get(localMigrateKey(), null); return !!(v && v.at); } catch (e) { return false; }
  }
  function localMarkMigrated(songs, pls) {
    try { coda.storage.set(localMigrateKey(), { at: Date.now(), songs: songs || 0, pls: pls || 0 }); } catch (e) { }
  }
  /** 又掉回非会员：把「已迁移」标记撤掉，下次续费还要再推一次新攒的收藏 */
  function localResetMigrated() {
    try { coda.storage.remove(localMigrateKey()); } catch (e) { }
  }

  /** 非会员期的本地收藏 → Apple：歌曲走 favorites 批量（100 首一条），歌单走 favorites +
   *  资料库，和手动收藏同一条路。每个账号只推一次，推过写标记，失败下次还会再试。 */
  /** 2.2.2：收藏三方对账（AM 原版 ⇄ 各区收藏 ⇄ 本机镜像）。
   *  入口只有搜索框「同步资料库」。以前这句只清缓存重拉歌单：本机攒下的收藏
   *  不会真推上去，云端有、本机没有的也没人补（实测云端 42 首 / 本机 40 首，
   *  差的两首谁也不管）。现在三步一次做完，并打一条可直接读数的诊断行。
   */
  var favSyncBusy = false;
  async function favoritesReconcile() {
    if (favSyncBusy) return null;
    favSyncBusy = true;
    var t0 = Date.now();
    var up = 0, failed = 0, down = 0, cloud = 0, localN = 0, deferred = 0;
    try {
      // 3.1.0：先把「点了但没写成」的补写回去，再对账，否则这些会算成「本机有、云端没有」
      // 又被上行写一遍（同一件事做两次）。
      try { deferred = await favDeferFlush(); } catch (e0) { deferred = 0; }
      favCache = null;
      var info = await favoritePlaylist(true).catch(function () { return null; });
      var ids = (info && info.ids) || {};
      cloud = (info && typeof info.total === 'number') ? info.total : 0;
      if (!cloud) { for (var q in ids) { if (/^\d+$/.test(q)) cloud++; } }
      var d0 = localLibData();
      var push = [], seenPush = {};
      for (var k in (d0.sg || {})) {
        if (!d0.sg[k]) continue;
        localN++;
        var cat = /^\d+$/.test(k) ? k : String((d0.sg[k].s && d0.sg[k].s.data && d0.sg[k].s.data.catalogId) || '');
        if (!/^\d+$/.test(cat) || ids[cat] || ids[k] || seenPush[cat]) continue;
        seenPush[cat] = 1;
        push.push(cat);
      }
      for (var i = 0; i < push.length; i += 100) {
        var chunk = push.slice(i, i + 100);
        var ok = false;
        for (var att = 0; att < 2 && !ok; att++) {
          try {
            await api('/v1/me/favorites', { method: 'POST', query: { 'ids[songs]': chunk.join(',') }, quiet: true });
            up += chunk.length;
            ok = true;
          } catch (e1) {
            if (att) failed += chunk.length;
            else await new Promise(function (r) { setTimeout(r, 300); });
          }
        }
      }
      // ③ 别区收藏在本区点亮：把整份 isrc 在本区目录认一遍，星立刻亮
      var mapped = 0, sfCur = '';
      try {
        sfCur = (await storefront().catch(function () { return ''; })) || sfNowSync() || '';
        var iList = Object.keys((info && info.isrcs) || {});
        if (sfCur && iList.length) mapped = await isrcResolveSweep(iList, sfCur, 4);
      } catch (e0) { }
      // 云端有、本机没有：把这次读到的曲目直接补进本地镜像，本机收藏数不再停在旧值
      try {
        var rows0 = (info && info.rows) || [];
        if (rows0.length && localKnownMember() === true) {
          var b0 = 0;
          for (var kb in d0.sg) { if (d0.sg[kb]) b0++; }
          localMirrorSongs(rows0);
          var d1 = localLibData(), a0 = 0;
          for (var ka in d1.sg) { if (d1.sg[ka]) a0++; }
          down = Math.max(0, a0 - b0);
        }
      } catch (e2) { }
      if (up || down) {
        favCache = null;
        try { coda.storage.set(likedPersistKey(), 'null'); } catch (e3) { }
        try { invalidatePlaylistCaches(); countDirty = true; } catch (e4) { }
      }
      var ms = Date.now() - t0;
      try {
        lgWarn('AM 收藏对账：云端 ' + cloud + ' 首 · 本机 ' + localN + ' 首 · 上行 ' + up +
          (failed ? '（失败 ' + failed + '）' : '') + ' · 下行 ' + down + ' · 本区（' + (sfCur || '未定') +
          '）认回 ' + mapped + ' 首' + (deferred ? ' · 补写 ' + deferred + ' 首' : '') +
          ' · 共用 ' + ms + 'ms');
      } catch (e5) { }
      return { cloud: cloud, local: localN, up: up, down: down, failed: failed, mapped: mapped, deferred: deferred, sf: sfCur, ms: ms };
    } catch (e) {
      try { lgWarn('AM 收藏对账：失败 ' + ((e && e.message) || '')); } catch (e6) { }
      return null;
    } finally {
      favSyncBusy = false;
    }
  }

  async function localMigrateToCloud() {
    if (localMigrateInFlight) return;
    if (localKnownMember() !== true) return;
    if (localMigrated()) return;
    var d0 = localLibData();
    if (localBookEmpty(d0)) { localMarkMigrated(0, 0); return; }
    localMigrateInFlight = true;
    var songs = 0, pls = 0;
    try {
      var idsS = Object.keys(d0.sg || {});
      for (var i = 0; i < idsS.length; i += 100) {
        var chunk = idsS.slice(i, i + 100);
        try {
          await api('/v1/me/favorites', { method: 'POST', query: { 'ids[songs]': chunk.join(',') }, quiet: true });
          songs += chunk.length;
        } catch (e) {
          lgWarn('AM 本地迁移：歌曲批（' + chunk.length + ' 首）没写进去 ' + ((e && e.message) || ''));
        }
      }
      var idsP = Object.keys(d0.pl || {});
      for (var j = 0; j < idsP.length; j++) {
        var cat = String(idsP[j] || '');
        if (!cat) continue;
        if (cat.indexOf('p.') === 0) continue;   // 已经是资料库 id 的，本来就在云端，别再推
        
        var okFav = false;
        try { await api('/v1/me/favorites', { method: 'POST', query: { 'ids[playlists]': cat }, quiet: true }); okFav = true; } catch (e) { }
        try {
          await api('/v1/me/library', { method: 'POST', query: { 'ids[playlists]': cat } });
          pls++;
        } catch (e) {
          if (okFav || /already|duplicate|exists|已存在/i.test(String((e && (e.body || e.message)) || ''))) pls++;
        }
      }
      invalidatePlaylistCaches();
      countDirty = true;
      localMarkMigrated(songs, pls);
      lgWarn('AM 本地迁移：已推送 ' + songs + ' 首歌曲 / ' + pls + ' 个歌单到 Apple');
      localToast('本地收藏已同步到 Apple Music');
    } catch (e) {
      lgWarn('AM 本地迁移：失败 ' + ((e && e.message) || ''));
    } finally {
      localMigrateInFlight = false;
    }
  }

  /** 会员期：云端「喜欢」整份镜像进本地；过期后这份就是唯一能显示的东西。 */
  function localMirrorSongs(remote) {
    if (localKnownMember() !== true) return;
    if (!Array.isArray(remote)) return;
    try {
      var d = localLibData();
      // 并集：云端这份为主，本地还没推上去的（非会员期攒的）保留，等迁移补写
      var next = {};
      var kk;
      for (kk in d.sg) { if (d.sg[kk]) next[kk] = d.sg[kk]; }
      var n = 0;
      var at0 = Date.now();
      var seenSong = {};
      for (var i = 0; i < remote.length && n < LOCAL_SONG_CAP; i++) {
        var k = localSongKeyOf(remote[i]);
        if (!k) continue;
        seenSong[k] = 1;
        next[k] = d.sg[k] || { s: localSongTrim(remote[i]), at: at0 - n };
        n++;
      }
      // 1.9.1：会员期 Apple 的喜欢列表就是准的。以前只做并集、只增不删，
      // 在官方 App 里取消的喜欢会一直留在本地，音乐库的「喜爱歌曲」比原版多出几首。
      var migrated0 = false;
      try { migrated0 = localMigrated(); } catch (e) { migrated0 = false; }
      // 曲目是分页读的（最多 12×100 条）：拿到 1200 首说明可能被截断，这轮不剪，
      // 免得把截断之外的喜欢误判成「原版已取消」。
      var trustS = migrated0 && remote.length > 0 && remote.length < 1200;
      if (!trustS && remote.length >= 1200) {
        try { lgWarn('AM 本地镜像：喜欢列表可能不全（' + remote.length + ' 首），这轮不剪枝'); } catch (e) { }
      }
      var goneS = 0;
      if (trustS) {
        var q;
        for (q in next) {
          if (!next[q] || !next[q].s) continue;
          if (seenSong[q]) continue;
          if (next[q].hold && Date.now() - Number(next[q].hold) < 600000) continue;
          // 3.7.2：标了本机收藏的（lo:1）永远不剪——Apple 列表里本来就不会有它
          if (next[q].lo) continue;
          delete next[q];
          goneS++;
        }
      }
      if (!goneS && JSON.stringify(next) === JSON.stringify(d.sg)) return;
      d.sg = next;
      localLibFlush();
      if (goneS) { try { lgWarn('AM 本地镜像：清掉 ' + goneS + ' 首 Apple 侧已取消的喜欢'); } catch (e) { } }
      lgWarn('AM 本地镜像：喜欢 ' + n + ' 首已同步到本地（过期后照旧显示）');
    } catch (e) { }
  }

  /** 会员期：云端资料库歌单镜像进本地（「喜爱歌曲」由喜欢列表顶，不重复记）。 */
  // 3.1.3：幽灵歌单探针。两张残留卡的根子都在「不敢删」：
  //   ①资料库列表比本地短时一律「先留着不动」，永远不收敛；
  //   ②目录 404 但没学到来源区服，就一直保留卡片。
  // 现在改成「问一次真身」：镜像行带 p.xxx 的直接问资料库对象（最权威），
  // 只有目录 id 的按「当前内容区 → cn/hk/tw/us」挨个问目录；任一处 200 就保留并记住区服，
  // 全部干净 404 才认定已不存在。网络/限流失败一律当「不知道」，绝不当删除依据。
  var plProbeAt = {};
  var plProbeRound = {};

  // 候选区服轮着来：每问一次换一批 4 个，两轮下来能覆盖 8 个区，
  // 避免「jp/sg 收藏的歌单在 hk 内容区被判 404」这种误删。
  function plSfCandidates(cat) {
    var list = [], i;
    function add(v) {
      var t = String(v || '').toLowerCase();
      if (/^[a-z]{2}$/.test(t) && list.indexOf(t) < 0) list.push(t);
    }
    try { add(catSfGet(cat)); } catch (e0) { }
    try { add(sfNowSync()); } catch (e1) { }
    try { add(storefrontCache); } catch (e2) { }
    var base = ['cn', 'hk', 'tw', 'us', 'jp', 'gb', 'kr', 'sg'];
    for (i = 0; i < base.length; i++) add(base[i]);
    return list;
  }

  async function plTruthProbe(cat, pid, budgetMs) {
    var c = String(cat || '');
    var p = String(pid || '');
    if (p.indexOf('p.') !== 0 && c.indexOf('p.') === 0) { p = c; c = ''; }
    var key = p || c;
    if (!key) return { sf: '', gone: false };
    var now = Date.now();
    if (plProbeAt[key] && now - plProbeAt[key] < 45000) return { sf: '', gone: false };
    plProbeAt[key] = now;
    plProbeRound[key] = (Number(plProbeRound[key]) || 0) + 1;
    var deadline = now + Math.max(900, Number(budgetMs) || 2000);
    var saw404 = 0, sawErr = 0, i;
    // ① 资料库对象最权威：还在资料库里就回 200，删掉 / 取消收藏就 404
    if (p.indexOf('p.') === 0) {
      try {
        await api('/v1/me/library/playlists/' + encodeURIComponent(p), { quiet: true });
        return { sf: '', gone: false };
      } catch (e) {
        if (/404|not-?found/i.test(String((e && e.message) || ''))) saw404++;
        else sawErr++;
      }
    }
    // ② 目录：换着区服问，认出来就记下来源区服
    if (c && c.indexOf('p.') !== 0 && /^[0-9a-z.\-]{6,}$/i.test(c)) {
      var all = plSfCandidates(c);
      var round = Number(plProbeRound[key]) || 1;
      var winStart = ((round - 1) * 4) % Math.max(1, all.length);
      var win = [];
      for (i = 0; i < 4 && i < all.length; i++) win.push(all[(winStart + i) % all.length]);
      for (i = 0; i < win.length; i++) {
        if (Date.now() > deadline) { sawErr++; break; }
        try {
          await api('/v1/catalog/' + win[i] + '/playlists/' + encodeURIComponent(c), { quiet: true });
          catSfSet(c, win[i]);
          return { sf: win[i], gone: false };
        } catch (e4) {
          if (/404|not-?found/i.test(String((e4 && e4.message) || ''))) saw404++;
          else sawErr++;
        }
      }
    }
    // 干净 404 且没有任何「不确定」（网络 / 限流 / 超时）才当作真的没了
    return { sf: '', gone: saw404 > 0 && !sawErr };
  }

  async function localMirrorPlaylists(remote) {
    if (localKnownMember() !== true) return;
    if (!Array.isArray(remote)) return;
    try {
      var d = localLibData();
      // 并集：本地已有的一条都不删（非会员期的还在等迁移），云端这条只做刷新 / 补进来
      var next = {};
      var kk;
      for (kk in d.pl) { if (d.pl[kk]) next[kk] = d.pl[kk]; }
      var n = 0;
      var at0 = Date.now();
      var seenPid = {}, seenCat = {}, catInfo = 0;
      for (var si = 0; si < remote.length; si++) {
        var sid = String((remote[si] && remote[si].id) || '');
        if (sid) seenPid[sid] = 1;
        var sc = localPlKeyOf(remote[si]);
        if (sc) { seenCat[sc] = 1; catInfo++; }
      }
      var migrated0 = false;
      try { migrated0 = localMigrated(); } catch (e) { migrated0 = false; }
      for (var i = 0; i < remote.length; i++) {
        var one = remote[i] || {};
        var title = String(one.title || '');
        if (/^(喜爱歌曲|我喜欢的音乐|favorites?|liked songs?)$/i.test(title.trim())) continue;
        var cat = localPlKeyOf(one);
        if (!cat) {
          // 资料库行常常只有 p.xxx，目录 id 记在「资料库↔目录」映射里；认不出就按 p.xxx 记，
          // 至少过期后卡片、标题、封面还在（详情点进去没有曲目，但不至于整条消失）
          try { var mp = plMapAll(); cat = (mp && mp[String(one.id || '')]) || ''; } catch (e) { cat = ''; }
          if (!cat && /^p\./.test(String(one.id || ''))) cat = String(one.id);
        }
        if (!cat) continue;
        next[cat] = d.pl[cat] || {
          cat: cat,
          title: title,
          coverUrl: String(one.coverUrl || ''),
          creatorName: String(one.creatorName || ''),
          trackCount: typeof one.trackCount === 'number' ? one.trackCount : 0,
          at: at0 - n,
        };
        // 1.8.6：记下它在 Apple 资料库里的 p.xxx，稍后据此清掉「原版已删、本地还留着」的幽灵歌单
        next[cat].pid = String(one.id || '');
        next[cat].m = 1;
        try { delete next[cat].hold; } catch (e) { }
        n++;
      }
      // 1.8.6：会员期 Apple 资料库是准的——原版里已经没有了（在 AM 里取消收藏、或早前删掉），
      // 本地这条镜像就得跟着删，否则音乐库会一直挂着一张点进去 404 的空卡片。
      // 只清「从云端镜像下来的」（带 m / pid，或本身就是 p. 键），非会员期自己攒的账一条不动。
      // 这轮云端列表可信：迁移早就完成、且列表确实拿到东西。此时本地账里「云端没有」的条目
      // 就是原版已经删掉的（在 AM 里取消收藏、或歌单下架），必须删，不然会一直挂空卡片。
      var trust = migrated0 && remote.length > 0;
      var seenTitle = {};
      for (var ti0 = 0; ti0 < remote.length; ti0++) {
        var tt0 = String((remote[ti0] && remote[ti0].title) || '').trim().toLowerCase();
        if (tt0) seenTitle[tt0] = 1;
      }
      // 1.3.6：列表比本地短（或多出本地没有的一堆）时，多半是这一轮取少了/取偏了，
      // 不能拿它当「Apple 侧已不存在」的证据 —— 之前就是这么一次删掉两张卡的。
      var pidLocalN = 0, p2;
      for (p2 in next) {
        var en2 = next[p2] || {};
        if (String(en2.pid || (p2.indexOf('p.') === 0 ? p2 : '')).indexOf('p.') === 0) pidLocalN++;
      }
      var listTrust = (remote.length >= pidLocalN) && remote.length > 0;
      var q0, gone = 0, heldBack = 0, suspects = [];
      for (q0 in next) {
        var en = next[q0] || {};
        var pid0 = String(en.pid || (q0.indexOf('p.') === 0 ? q0 : ''));
        if (pid0) {
          if (seenPid[pid0]) continue;
          if (!listTrust) { heldBack++; suspects.push({ k: q0, cat: String(en.cat || (q0.indexOf('p.') === 0 ? '' : q0)), pid: pid0 }); continue; }
          delete next[q0];
          gone++;
          continue;
        }
        // 没有 p.xxx 的老条目：key 或标题在云端列表里出现过就留着，否则在可信轮次删掉
        if (!trust) continue;
        if (seenCat[q0]) continue;
        var ttl0 = String(en.title || '').trim().toLowerCase();
        if (ttl0 && seenTitle[ttl0]) continue;
        // 刚在本机点过收藏（hold 未过期）就别删：Apple 建条目要几秒到几十秒，
        // 这期间列表里还没有它，删了就成了「收藏一下卡片就没了」
        if (en.hold && Date.now() - Number(en.hold) < 600000) continue;
        delete next[q0];
        gone++;
      }
      // 3.1.3：删掉的歌单不再「无限先留着」。每轮最多验 2 条（并行、1.4 秒封顶），
      // 问出来的真身是 404 就清掉；问不清（换区、限流、网络）就留着，下一轮接着验。
      var killed = 0;
      if (heldBack && suspects.length) {
        try {
          var pend = suspects.slice(0, 2);
          var rs = await Promise.all(pend.map(function (it) {
            return plTruthProbe(it.cat, it.pid, 1400).catch(function () { return { sf: '', gone: false }; });
          }));
          for (var ry = 0; ry < pend.length; ry++) {
            if (!rs[ry] || !rs[ry].gone) continue;
            var tk = pend[ry].k;
            if (!next[tk]) continue;
            delete next[tk];
            try { plMarkGone(pend[ry].pid); if (pend[ry].cat) plMarkGone(pend[ry].cat); } catch (eP) { }
            heldBack--; killed++;
          }
          if (killed) { gone += killed; try { lgWarn('AM 资料库：探针确认 ' + killed + ' 个歌单 Apple 侧已不存在，清掉残留卡片'); } catch (eR) { } }
        } catch (eQ) { }
      }
      if (gone) { try { lgWarn('AM 资料库：清掉 ' + gone + ' 个 Apple 侧已不存在的本地镜像歌单'); } catch (e) { } }
      if (heldBack) { try { lgWarn('AM 资料库：本轮列表比本地短（' + remote.length + ' < ' + pidLocalN + '），' + heldBack + ' 个歌单待下轮再验'); } catch (e) { } }
      // 同一条歌单如果既按目录 id、又按 p.xxx 记过，留目录 id 那条
      var byTitle = {};
      var q;
      for (q in next) { if (next[q] && q.indexOf('p.') !== 0) byTitle[String(next[q].title || '')] = 1; }
      for (q in next) {
        if (q.indexOf('p.') === 0 && byTitle[String((next[q] || {}).title || '')]) delete next[q];
      }
      if (JSON.stringify(next) === JSON.stringify(d.pl)) return;
      d.pl = next;
      localLibFlush();
    } catch (e) { }
  }

  // ===== 本地收藏兜底：只在「Apple 明确拒绝」或「已确认非会员」时接管 =============
  // 会员账号、以及本地库为空的账号，全部原样走 1.6.9 的实现，不新增请求、不改返回值。
  var __caps = __pluginDef.capabilities;
  var __mt = __caps['mutations@1'];
  var __lib = __caps['library@1'];
  var __catCap = __caps['catalog@1'];

  var __likeSong = __mt.likeSong;
  __mt.likeSong = async function (s, liked) {
    var on = !!liked;
    if (localKnownMember() === false && localSongSet(s, on)) {
      localResetMigrated();
      countDirty = true;
      // 1.7.0：本地记账也算「收藏集合变了」，快照与缓存一起作废，宿主下次问就是新状态
      try { coda.storage.set(likedPersistKey(), 'null'); } catch (e) { }
      try { coda.storage.set(favPersistKey(), 'null'); } catch (e) { }
      localToast(on ? '已收藏（本地）' : '已取消收藏（本地）');
      try { lgWarn('AM 收藏：本地记账 ' + (on ? 'like ' : 'unlike ') + localSongKeyOf(s) + '（非会员）'); } catch (e) { }
      // 1.7.1：已确认非会员就不再往 Apple 打——那些请求必然 40015，只会刷一屏红日志
      return;
    }
    try {
      var resL = await __likeSong(s, on);
      // 1.8.3：会员期写进 Apple 的同时记一份本地镜像，过期后收藏不掉
      if (localKnownMember() === true && localSongKeyOf(s)) {
        try { localSongSet(s, on); } catch (e) { }
      }
      try { Promise.resolve().then(localMigrateToCloud).catch(function () { }); } catch (e) { }
      return resL;
    } catch (e) {
      if (localKnownMember() === true) {
        // 会员态取消一个「只在本地账里」的歌：Apple 那边本来就没有，清掉本地记录就算完成
        if (!on && localSongLiked(s)) {
          localSongSet(s, false);
          lgWarn('AM 收藏：会员态清掉本地记录 ' + localSongKeyOf(s));
          return;
        }
        if (on && !localFallbackAllowed(e)) throw e;
      }
      if (!localFallbackAllowed(e)) throw e;
      if (!localSongSet(s, on)) throw e;
      countDirty = true;
      try { coda.storage.set(likedPersistKey(), 'null'); } catch (e2) { }
      try { coda.storage.set(favPersistKey(), 'null'); } catch (e2) { }
      localToast(on ? '已收藏（本地）' : '已取消收藏（本地）');
      try { lgWarn('AM 收藏：Apple 拒绝写入，已记到本地 ' + (on ? 'like ' : 'unlike ') + localSongKeyOf(s)); } catch (e2) { }
    }
  };

  var __subscribePlaylist = __mt.subscribePlaylist;
  __mt.subscribePlaylist = async function (pl, subscribed) {
    var on = !!subscribed;
    if (String(keyOf(pl) || '') === LOCAL_FAV_ID) {
      throw coda.sources.error('unsupported', '「喜爱歌曲（本地）」是系统歌单，不用取消收藏');
    }
    if (localKnownMember() === false && localPlSet(pl, on)) {
      localResetMigrated();
      localToast(on ? ('已收藏到「' + localPlTitle(pl && pl.title) + '」') : '已取消收藏（本地）');
      try { lgWarn('AM 歌单收藏：本地记账 ' + localPlKeyOf(pl) + ' → ' + (on ? '收藏' : '取消')); } catch (e) { }
      // 1.2.0：收藏这一下宿主没带曲目数，先补一次再返回，音乐库卡片就不会是「0 首」
      if (on) {
        try {
          var pr1 = localPlEnrich(localPlKeyOf(pl));
          if (pr1 && pr1.then) await Promise.race([pr1.catch(function () { }), sleepMs(3000)]);
        } catch (e1) { }
      }
      return;
    }
    try {
      var resP = await __subscribePlaylist(pl, on);
      // 1.8.3：会员期写进 Apple 的同时记一份本地镜像，过期后歌单照旧在
      if (localKnownMember() === true && localPlKeyOf(pl)) {
        try { localPlSet(pl, on); } catch (e) { }
        if (on) { try { plMarkBack(String((pl && pl.id) || '')); plMarkBack(String(keyOf(pl) || '')); } catch (e) { } }
      }
      try { Promise.resolve().then(localMigrateToCloud).catch(function () { }); } catch (e) { }
      return resP;
    } catch (e) {
      if (localKnownMember() === true) {
        // 会员态取消一个只在本地账里的歌单：Apple 侧没有可删的，清本地记录即为完成
        if (!on && localPlHas(pl)) {
          localPlSet(pl, false);
          countDirty = true;
          invalidatePlaylistCaches();
          lgWarn('AM 歌单收藏：会员态清掉本地记录 ' + localPlKeyOf(pl));
          return;
        }
        if (on && !localFallbackAllowed(e)) throw e;
      }
      if (!localFallbackAllowed(e)) throw e;
      if (!localPlSet(pl, on)) throw e;
      localToast(on ? ('已收藏到「' + localPlTitle(pl && pl.title) + '」') : '已取消收藏（本地）');
      try { lgWarn('AM 歌单收藏：Apple 拒绝写入，已记到本地 ' + localPlKeyOf(pl)); } catch (e2) { }
      if (on) {
        try {
          var pr2 = localPlEnrich(localPlKeyOf(pl));
          if (pr2 && pr2.then) await Promise.race([pr2.catch(function () { }), sleepMs(3000)]);
        } catch (e3) { }
      }
    }
  };

  // 4.7.5：同一句日志在窗口内只打一次。宿主开屏会把「喜欢列表」「推荐位」各问两三次，
  // 内容一样却刷两三遍，日志里看着像插件在重复干活。
  // 4.7.7：判重不能拿整句比——「索引 3ms」「索引 2ms」数字一差就当成新内容照打（真机日志
  // 里那两行就是这么漏出去的）。现在数字一律折成 #，比的是「说的是同一件事」。
  var logOnceAt = {};
  function logOnce(key, msg, windowMs) {
    try {
      var now = Date.now();
      var norm = String(msg == null ? '' : msg).replace(/\d+/g, '#');
      var last = logOnceAt[key];
      if (last && last.n === norm && now - last.at < (windowMs || 60000)) return;
      logOnceAt[key] = { at: now, m: msg, n: norm };
      lgWarn(msg);
    } catch (eLO) { }
  }

  var __getLikedSongs = __lib.getLikedSongs;
  __lib.getLikedSongs = async function () {
    var remote = null, err = null;
    try { remote = await __getLikedSongs.call(this); } catch (e) { err = e; }
    // 1.8.3：会员期先把云端「喜欢」镜像进本地，过期后才有东西可显示
    if (remote && !err) {
      try { localMirrorSongs(remote); } catch (e) { }
      try { Promise.resolve().then(localMigrateToCloud).catch(function () { }); } catch (e) { }
    }
    try { await localCatEnsure(); } catch (e) { }
    var localRows = localLikedSongRows();
    try { var healedN = localOnlyEnsure(); if (healedN) localRows = localLikedSongRows(); } catch (eH) { }
    if (!localRows.length) {
      if (err) {
        // 1.7.0：已确认非会员时，Apple 侧那几条 403 是必然的（没资料库权限），
        // 本地又刚好清空了收藏——这时该给宿主一个空列表，而不是把「喜欢」整页打成报错。
        if (localKnownMember() === false) {
          coda.log.info('AM 喜欢列表：非会员且本地为空，返回空列表（Apple 侧 403 已忽略）');
          return [];
        }
        throw err;          // 会员/未知态：失败照旧报给宿主
      }
      return remote;
    }
    var out = [], seen = {}, seenIsrc = {};
    function push(row) {
      var k = localSongKeyOf(row);
      // 1.7.0：换区后同一首歌两套 id，只按 id 去重会出现两份；有 isrc 就先按 isrc 认
      var is = String((row && row.isrc) || '') || '';
      if (is) {
        if (seenIsrc[is]) return;
        seenIsrc[is] = 1;
      } else if (!k || seen[k]) return;
      if (k) seen[k] = 1;
      out.push(row);
    }
    for (var i = 0; i < (remote || []).length; i++) push(remote[i]);
    var added = 0;
    for (var j = 0; j < localRows.length; j++) {
      var k2 = localSongKeyOf(localRows[j]);
      if (k2 && !seen[k2]) added++;
      push(localRows[j]);
    }
    // 远程列表里可能已经有同一首歌（刚点完的补偿表），本地认它是喜欢就先点亮，
    // 免得并集去重时反而把「已收藏」的标记丢掉。
    for (var m = 0; m < out.length; m++) {
      if (out[m] && !out[m].isLiked && localSongLiked(out[m])) {
        out[m].isLiked = true; out[m].liked = true; out[m].favorite = true; out[m].isFavorite = true;
      }
    }
    try {
      // 3.8.1：把本机收藏那几首的名字一并写出来。用户说「收藏的歌会从歌单消失」时，
      // 日志里能直接看到丢的是哪两首，不用靠猜。
      var loNames = [];
      for (var ln = 0; ln < out.length && loNames.length < 4; ln++) {
        var alN = String((out[ln] && out[ln].album) || '');
        if (alN.indexOf(LOCAL_ONLY_MARK) >= 0) loNames.push(String((out[ln] && out[ln].title) || ''));
      }
      // 4.7.5：宿主开屏会连调两次，同一句以前就刷两遍。同一份内容 2 分钟内只打一次。
      var likesNote = 'AM 喜欢列表：本地收藏补 ' + added + ' 首（共 ' + out.length + '）· 本机收藏 ' +
        pendingLocalCount() + '(补偿表)/' + localOnlyStored() + '(本地库)' +
        (loNames.length ? '· 本机曲目 ' + loNames.join('／') : '') +
        (err ? '· Apple 侧读取失败已忽略' : '');
      logOnce('likes', likesNote, 120000);
    } catch (e) { }
    return out;
  };

  // 1.1.7：非会员收藏的歌单只有本机记账，trackCount 往往是 0（收藏那一下宿主没带数字），
  // 音乐库里就成了一排「0 首」的卡片。这里按目录 id 静默补一次曲目数与封面，
  // 30 分钟内同一条只试一次；补完下一次刷新卡片就是真实首数，点开也能播。
  var plEnrichAt = {};
  var plEnrichJob = {};   // 同一目录 id 只发一次请求，并发调用共享同一个 promise；
                          // 否则宿主连调两次时，后一次被 30 分钟节流挡住会直接返回 0 首
  function localPlEnrich(cat) {
    var c = String(cat || '');
    if (!c || c.indexOf('p.') === 0) return null;
    if (plEnrichJob[c]) return plEnrichJob[c];
    if (plEnrichAt[c] && Date.now() - plEnrichAt[c] < 30 * 60 * 1000) return null;
    plEnrichAt[c] = Date.now();
    plEnrichJob[c] = Promise.resolve().then(async function () {
      var out = null;
      try {
        out = await __getPlaylistDetail.call(__catCap, { id: 'pl.' + c, data: { catalogId: c } });
      } catch (e) {
        try { coda.log.info('AM 本地歌单：补曲目失败 ' + c + ' ' + ((e && e.message) || '')); } catch (e2) { }
        return;
      }
      try {
        var d = localLibData();
        var e0 = d.pl[c] || d.pl[LOCAL_PL_PREFIX + c];
        if (!e0) return;
        var n = 0;
        if (out && out.songs && out.songs.length) n = out.songs.length;
        else if (out && out.playlist && typeof out.playlist.trackCount === 'number') n = out.playlist.trackCount;
        var cv = String((out && out.playlist && out.playlist.coverUrl) || '');
        var ch = 0;
        if (n && e0.trackCount !== n) { e0.trackCount = n; ch = 1; }
        if (cv && !e0.coverUrl) { e0.coverUrl = cv; ch = 1; }
        if (ch) {
          localLibFlush();
          try { lgWarn('AM 本地歌单：已补上曲目数 ' + c + ' → ' + n); } catch (e3) { }
        }
      } catch (e) { }
    });
    return plEnrichJob[c];
  }

  /**
   * 同一条歌单会被 Apple 按区服给出不同的语言名（「はじめての『アンパンマン』」与
   * 「ANPANMAN Essentials」、韩文版与英文版），目录 id 也不同，只比 id / 标题会漏。
   * 但它们的封面和曲目数是同一份 —— 换区后音乐库里就会多出一张「名字不同、歌一样」
   * 的卡片。这里用「封面基址 + 曲目数」当内容指纹，把后来的同内容卡片并掉。
   * 封面 BAS 里不同尺寸共用同一基址，先剥掉尺寸段再比；没有封面或首数未知的不参与，
   * 避免把两张占位封面的空歌单误并。
   */
  function plArtBase(u) {
    var s0 = String(u || '');
    if (!s0) return '';
    var m0 = /^(.*?\.(?:jpg|jpeg|png|webp))(?=\/|$)/i.exec(s0);
    return m0 ? m0[1].toLowerCase() : s0.toLowerCase();
  }
  function plCountOf(pl) {
    return Number((pl && (pl.trackCount || (pl.data && pl.data.trackCount))) || 0) || 0;
  }
  // 同一条歌单在不同区服换语言名、换目录 id，但封面是同一张图；首数会因各区版权
  // 差几条（实测「日本 K 歌热门」110 首 vs「カラオケヒッツ」100 首）。所以只认
  // 封面基址，首数只用来挡「共用同一张模板图的两条不同歌单」。
  function plContentKey(pl) {
    if (!pl) return '';
    var cover = pl.coverUrl || (pl.data && pl.data.coverUrl) || pl.artworkUrl || '';
    return plArtBase(cover);
  }
  function plDedupeSameContent(rows) {
    var seen = {}, out = [], merged = 0;
    for (var i = 0; i < rows.length; i++) {
      var k = plContentKey(rows[i]);
      var prev = k ? seen[k] : null;
      if (prev) {
        var n1 = plCountOf(prev), n2 = plCountOf(rows[i]);
        // 首数接近（相差 40% 以内）或有一边还没数出来，就当同一条
        var samePl = !n1 || !n2 || Math.min(n1, n2) / Math.max(n1, n2) >= 0.6;
        if (samePl) {
          merged++;
          plAliasAdd(k, prev.title);
          plAliasAdd(k, rows[i].title);
          // 并掉的那条有曲目数、留下来的没有：把数补上，免得卡片没有「N 首」
          if (!n1 && n2) {
            try {
              if (prev.trackCount != null) prev.trackCount = n2;
              else if (prev.data && prev.data.trackCount != null) prev.data.trackCount = n2;
            } catch (eC) { }
          }
          continue;
        }
      }
      if (k && !prev) seen[k] = rows[i];
      out.push(rows[i]);
    }
    if (merged) {
      try { lgWarn('AM 资料库：合并 ' + merged + ' 个同内容歌单（不同区服语言名）'); } catch (e) { }
    }
    return out;
  }

  // ---- 直连 Apple 资料库歌单（1.3.6） --------------------------------------
  // 宿主给的 getUserPlaylists 偶尔会少给（资料库刚变、换区、列表分页），而本地镜像
  // 是拿它当「Apple 侧有没有」的唯一依据——少给一次就会把好几张卡当幽灵删掉。
  // 这里再直连一次 /v1/me/library/playlists 做并集，谁多听谁的。
  var libDiagAt = 0;
  var libDirectAt = 0;
  var libDirectCache = null;
  var REMOTE_LIB_TTL_MS = 90 * 1000;

  async function remoteLibraryPlaylists(force) {
    if (!force && libDirectCache && Date.now() - libDirectAt < REMOTE_LIB_TTL_MS) return libDirectCache;
    var out = [];
    try {
      var res = await apiRaw('/v1/me/library/playlists', { query: { limit: '100', include: 'catalog' } });
      if (res && res.ok) {
        var text = '';
        try { text = await res.text(); } catch (e) { text = ''; }
        var j = {};
        try { j = text ? JSON.parse(text) : {}; } catch (e) { j = {}; }
        var rows = (j && j.data) || [];
        for (var i = 0; i < rows.length; i++) {
          var at = rows[i].attributes || {};
          var id = String(rows[i].id || '');
          if (!id) continue;
          var cat = '';
          try {
            var cd = (rows[i].relationships && rows[i].relationships.catalog && rows[i].relationships.catalog.data) || [];
            if (cd[0] && cd[0].id) cat = String(cd[0].id).replace(/^pl\./, '');
          } catch (e) { cat = ''; }
          var count = Number(at.trackCount);
          if (!isFinite(count)) count = 0;
          out.push({
            id: id,
            title: String(at.name || ''),
            coverUrl: resolveArtwork(at.artwork) || '',
            trackCount: count,
            creatorName: String(at.curatorName || ''),
            type: 'playlist',
            isLiked: false,          // 同 localPlObject：绝不能是 true
            isOwned: !!at.canEdit,
            isSubscribed: true,
            data: { catalogId: cat, trackCount: count },
          });
        }
      }
    } catch (e) { out = []; }
    libDirectAt = Date.now();
    libDirectCache = out;
    return out;
  }

  /** 把「用户自己新建的歌单」排除掉：它们不是收藏，插进来会抢卡位 */
  function remoteLibFilterOwn(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i] || !rows[i].id) continue;
      if (rows[i].isOwned) continue;
      out.push(rows[i]);
    }
    return out;
  }

  // ---- 搜索框手动重建（1.3.6）-----------------------------------------------
  // 在搜索框输入「同步资料库」，清掉全部删除标记、详情缓存、直连缓存，强制重取一遍。
  // 换区/装新版之后卡片不对，输这一句就够，不用重装插件、不用等 7 天。
  // ---- 搜索框「换区」提示（1.3.7）------------------------------------------
  // 只写「换区」两个字时，把能用的区服命令一次列清楚：常用的一行、其余一行、
  // 语法一行；完整清单同时写进插件日志，方便翻。
  var REGION_HINT_COMMON = '国区 cn · 港区 hk · 台区 tw · 日区 jp · 韩区 kr · 美区 us · 英区 gb · 澳区 au · 加区 ca · 新马区 sg';
  var REGION_HINT_MORE = '澳门区 mo · 墨西哥 mx · 巴西 br · 阿根廷 ar · 智利 cl · 哥伦比亚 co · 秘鲁 pe · 菲区 ph · 印尼 id · 越区 vn · 泰区 th · 马区 my · 印度 in';
  var REGION_HINT_MORE2 = '德区 de · 法区 fr · 意区 it · 西区 es · 荷区 nl · 爱尔兰 ie · 比利时 be · 瑞士 ch · 奥地利 at · 瑞典 se · 挪威 no · 丹麦 dk · 芬兰 fi · 波兰 pl · 捷克 cz · 葡萄牙 pt · 希腊 gr · 土区 tr · 俄区 ru · 乌克兰 ua · 以色列 il · 阿联酋 ae · 沙特 sa · 南非 za · 新西兰 nz';

  // 1.6.5：提示只放一遍（不再「同一条 2.7 秒后补放」），并且加两道闸：
  // 任意提示之间至少隔 6 秒；同一句话 20 秒内不重复。连点回车、反复清空输入都不会一直弹。
  var HINT_GAP_ANY = 6000;
  var HINT_SAME_TEXT_GAP = 20000;
  var HINT_STEP = 2600;
  var hintLastAny = 0;
  var hintLastText = '';
  var hintLastTextAt = 0;
  function showHintLines(lines) {
    var now = Date.now();
    if (now - hintLastAny < HINT_GAP_ANY) return;
    var sig = lines.join('|');
    if (sig === hintLastText && now - hintLastTextAt < HINT_SAME_TEXT_GAP) return;
    hintLastAny = now;
    hintLastText = sig;
    hintLastTextAt = now;
    for (var i = 0; i < lines.length; i++) {
      (function (line, at) {
        if (at === 0) { try { coda.ui.toast(line); } catch (e0) { } }
        else setTimeout(function () { try { coda.ui.toast(line); } catch (e1) { } }, at);
      })(lines[i], i * HINT_STEP);
    }
  }

  var regionHintAt = 0;
  async function regionHintTake(keyword) {
    var raw = cmdStrip(keyword);
    if (!/^(换区|区服|区服列表|换区列表|换区帮助|区服帮助|换区命令)$/.test(raw)) return false;
    if (Date.now() - regionHintAt < 2000) return true;
    regionHintAt = Date.now();
    var cur = '';
    try { cur = String((await storefront()) || ''); } catch (e) { }
    try {
      lgWarn('Apple Music 插件，让音乐无国界。切区只换「能看到哪些内容」，资料库、收藏、推荐仍属于你自己的账号，不用那个区的 Apple ID、订阅或代理。');
      lgWarn('换区（常用）：' + REGION_HINT_COMMON);
      lgWarn('换区（其他）：' + REGION_HINT_MORE);
      lgWarn('换区（其他）：' + REGION_HINT_MORE2);
      lgWarn('换区（语法）：只写区名就切（「国区」「港区」「/jp」）；「跟随」回账号地区；区名后面带歌名（「港区 陈奕迅」）按普通搜索走，不切区。当前内容区：' + (cur || '跟随账号'));
    } catch (e3) { }
    showHintLines([
      '换区｜让音乐无国界 · 当前 ' + (cur ? cur.toUpperCase() : '跟随账号'),
      '写「港区」或 /hk 就切（也可点下面区名）·「跟随」回账号地区',
      '区名后带歌名＝普通搜索 · 全部区服见日志',
    ]);
    return true;
  }

  // ---- 搜索框「菜单」（1.4.0，1.7.9 起是教程目录 + 六条详情）-----------------
  // 搜「菜单」= 教程目录（联想词逐条列出，点一条看详情）；搜「菜单 3」= 直接看第 3 条。
  // 正文只写一份：日志打全文，联想词点进来打同一条。
  var MENU_TUTORIAL = [
    ['内容区', '写「港区」「/jp」切区，「跟随」回账号地区，「换区」列全部区服。不用该区 ID、订阅或代理。'],
    ['播放', 'AM 曲目是 FairPlay 加密的，插件按「同一条录音」把它换成内置音源的地址，优先真无损，拿不到才退一档；五家平台都没有的录音（VIP 独占、台版独售、已下架）就只能空着。'],
    ['探索页', '「开狂暴」每个分类各占一行，「关狂暴」整页约 50 个歌单，回探索页生效。'],
    ['资料库', '「同步资料库」把各区收藏对齐到你的账号；重复歌单并成一张，卡名跟当前区服。'],
    ['存储', '「缓存」看总占用，「本地歌单」只看那一组；只读统计，不动数据。'],
    ['语法', '「港区 陈奕迅」按普通搜索走，不切区；写「菜单」随时回目录。'],
    ['歌词', '逐字优先：先查免登录的逐字词库（按 Apple/网易/QQ 的曲目号），再取网易云 yrc、Apple 自己的 TTML；都没有才退到行级词。标题或时长对不上宁可不给。'],
    ['匹配自检', '某首歌放不了、想知道卡在哪一环，写「测匹配 歌名|艺人|时长秒」（后两段可省）。它会真跑一遍搜索和打分，日志里列出每个源搜到几条、同名几条、前几条候选的分数与卡在哪道门，最后对最优那条真去要一次地址。'],
  ];
  var menuHintAt = 0;
  async function menuHintTake(keyword) {
    var raw = cmdStrip(keyword);
    var pick = /^(菜单|教程)\s*([1-9])([^0-9]|$)/.exec(raw);
    if (!pick && !/^(菜单|指令|命令|指令列表|命令列表|菜单列表|帮助菜单|玩法|教程)$/.test(raw)) return false;
    if (Date.now() - menuHintAt < 2000) return true;
    menuHintAt = Date.now();
    // 「菜单 3」：只讲那一条；正文按标点切句，长句不会被截断
    if (pick) {
      var nSel = Number(pick[2]);
      var itSel = MENU_TUTORIAL[nSel - 1];
      if (!itSel) return true;
      try { lgWarn('教程 ' + nSel + '｜' + itSel[0] + '：' + itSel[1]); } catch (eS) { }
      var chunks = [];
      try {
        var parts = [];
        var segs = String(itSel[1]).split(/[。；]/);
        for (var qi = 0; qi < segs.length; qi++) {
          var q = segs[qi];
          if (!q) continue;
          if (q.length <= 40) { parts.push(q + '。'); continue; }
          var subs = q.split('，');
          var acc = '';
          for (var u = 0; u < subs.length; u++) {
            var piece = subs[u] + (u < subs.length - 1 ? '，' : '');
            if (acc && (acc.length + piece.length) > 40) { parts.push(acc); acc = piece; }
            else acc += piece;
          }
          if (acc) parts.push(acc);
        }
        var buf = '';
        for (var pi = 0; pi < parts.length; pi++) {
          if (buf && (buf.length + parts[pi].length) > 40) { chunks.push(buf); buf = parts[pi]; }
          else buf += parts[pi];
        }
        if (buf) chunks.push(buf);
      } catch (eCh) { chunks = [String(itSel[1])]; }
      var showLines = ['教程 ' + nSel + '／' + MENU_TUTORIAL.length + '｜' + itSel[0]].concat(chunks.slice(0, 2));
      for (var ci = 0; ci < showLines.length; ci++) {
        (function (line, delay) {
          setTimeout(function () { try { coda.ui.toast(line); } catch (eT2) { } }, delay);
        })(showLines[ci], 1200 * ci);
      }
      return true;
    }
    var cur = '';
    try { cur = String((await storefront()) || ''); } catch (e) { }
    var rageNow = false, fuzzyNow = false;
    try { rageNow = !!rageOn(); } catch (eR) { }
    try { fuzzyNow = !!relayFuzzyOn(); } catch (eF) { }
    var onOff = function (v) { return v ? '开' : '关'; };
    // 2.4.29：写「菜单」只报当前开关状态，不再把整套教程刷进运行日志
    //（用户要的是状态，不是说明书；单条教程仍可用「菜单 1」…「菜单 8」按需看）。
    var stateLine = '现在：内容区 ' + (cur ? cur.toUpperCase() : '跟随账号') + ' · 狂暴 ' + onOff(rageNow);
    try { lgWarn(stateLine); } catch (e0) { }
    showHintLines(['菜单｜' + stateLine.replace(/^现在：/, '')]);
    return true;
  }

  var fuzzyCmdAt = 0;
  /** 搜索框「开模糊 / 关模糊 / 模糊开关」：对外的唯一口径，旧「开翻唱」等词只做别名 */
  function relayFuzzyTake(keyword) {
    var raw = cmdStrip(keyword);
    var mF = /^(开模糊|关模糊|模糊开关|模糊匹配|翻唱模糊|开翻唱|关翻唱|翻唱开关|翻唱兜底)$/.exec(raw);
    if (!mF) return false;
    var word = mF[1];
    var explicit = /^(开模糊|关模糊|开翻唱|关翻唱)$/.test(word);
    // 切换词防连点；明确的开/关按原话执行，连打两次也不会反
    if (!explicit && Date.now() - fuzzyCmdAt < 2500) return true;
    fuzzyCmdAt = Date.now();
    // 2.6.0：播放端不再跨源匹配，这个开关没有作用对象了，回一句就完
    try { lgWarn('模糊：已停用（跨源匹配已内置）'); } catch (e) { }
    try { coda.ui.toast('模糊：已停用（跨源匹配已内置）'); } catch (e2) { }
    return true;
  }

  var subCmdAt = 0;

  var rageCmdAt = 0;
  /** 搜索框「开狂暴 / 关狂暴 / 狂暴开关」：探索页分类是全量铺开还是只留约 50 个 */
  function rageTake(keyword) {
    var raw = cmdStrip(keyword);
    if (!/^(开狂暴|关狂暴|狂暴开关|狂暴模式)$/.test(raw)) return false;
    var explicit = raw === '开狂暴' || raw === '关狂暴';
    if (!explicit && Date.now() - rageCmdAt < 2500) return true;
    rageCmdAt = Date.now();
    var on = raw === '开狂暴' ? true : raw === '关狂暴' ? false : !rageOn();
    rageSet(on);
    try {
      lgWarn('探索：狂暴模式 ' + (on ? '已打开（每个分类各占一行、不限行数、每行不截条数）' : '已关闭（整页约 50 个歌单）'));
    } catch (e) { }
    try { coda.ui.toast(on ? '狂暴模式：开（探索页分类全量铺开）' : '狂暴模式：关（整页约 50 个歌单）'); } catch (e2) { }
    // 规则变了，把货架清单重排一次并让宿主重取，回到探索页就是新结构
    Promise.resolve().then(function () { return EXPLORE_CAPS.getShelves(); }).then(function (rows) {
      exploreShelfSync(rows);
      exploreCacheSave(rows);
      if (pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e3) { } }
      try { lgWarn('探索：已按' + (on ? '狂暴' : '适度') + '重排 ' + rows.length + ' 行'); } catch (e4) { }
    }).catch(function () { });
    return true;
  }

  var coverCmdAt = 0;
  /** 5.3.0 搜索框「封面」：封面取图尺寸。写「封面」在档位里轮换，写「原画封面」「高清封面」
   *  「封面省流」直接指定。宿主取图只会在 URL 后拼 ?param=N，mzstatic 不认，所以尺寸完全
   *  由这里决定；播放页（1536）和列表行（96/160）用的是同一个 URL，档位调低一定会在播放页
   *  被放大糊掉。5.5.0 起一律走 WebP 编码，同样 1200px 从 386KB 降到 145KB。 */
  function coverTake(keyword) {
    var raw = cmdStrip(keyword);
    if (!/^(封面|封面画质|封面清晰度|封面大小|高清封面|封面高清|封面标准|封面省流|原画封面|封面原画)$/.test(raw)) return false;
    if (Date.now() - coverCmdAt < 2000) return true;
    coverCmdAt = Date.now();
    var cur = coverPx();
    var want;
    if (/原画/.test(raw)) want = 1400;
    else if (/高清/.test(raw)) want = 1200;
    else if (/标准/.test(raw)) want = 700;
    else if (/省流/.test(raw)) want = 400;
    else want = cur >= 1400 ? 1200 : (cur >= 1200 ? 700 : (cur >= 700 ? 400 : 1400));
    try { coda.storage.set(COVER_KEY, String(want)); } catch (e) { }
    var name = coverModeName(want);
    var tail = want >= 1400 ? '（母版全分辨率，约 176KB 一张）'
      : (want >= 1200 ? '（播放页、锁屏铺满 3x 屏不糊；列表封面约 145KB 一张）'
        : (want >= 700 ? '（省一半流量，播放页大图略软）' : '（列表最快，播放页会明显发虚）'));
    try { lgWarn('封面：' + name + ' ' + want + 'px' + tail); } catch (e2) { }
    try { coda.ui.toast('封面：' + name + ' ' + want + 'px'); } catch (e3) { }
    // 已经映射过的行还带着旧尺寸的地址，让宿主重取一次列表/页面
    Promise.resolve().then(function () {
      if (pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e4) { } }
    });
    return true;
  }

  // ---- 搜索框「测匹配」（3.8.3）：把「这首放不了」拆成能看见的三段 ----------
  // 真机日志里只有一句「候选 0」，分不清是平台架子上没有这条录音，还是搜到了
  // 却被标题/艺人/时长/版本四道门挡掉，还是认出来了但通道不给地址。这三件事的
  // 修法完全不同，所以给一条命令把整条链路摊开：先真搜一轮，再逐条打分并写出
  // 卡在哪道门，最后对最优那条真去要一次地址。
  // 用法：测匹配 歌名|艺人|时长秒（后两段可省），例如「测匹配 晴天|周杰伦|269」
  var matchCmdAt = 0;
  async function matchTake(keyword) {
    var raw = String(cmdStrip(keyword) || '');
    var head = /^测匹配\s*([\s\S]*)$/.exec(raw);
    if (!head) return false;
    if (Date.now() - matchCmdAt < 5000) return true;
    matchCmdAt = Date.now();
    var parts = String(head[1] || '').split(/[|｜]/);
    var title = String(parts[0] || '').trim();
    var artist = String(parts[1] || '').trim();
    var sec = Number(parts[2]) || 0;
    if (!title) {
      try { lgWarn('[匹配自检] 用法：测匹配 歌名|艺人|时长秒，例如「测匹配 晴天|周杰伦|269」'); } catch (e0) { }
      try { coda.ui.toast('用法：测匹配 歌名|艺人|时长秒'); } catch (e1) { }
      return true;
    }
    try { coda.ui.toast('匹配自检中…（约 10 秒）'); } catch (e2) { }
    var item = {
      title: title,
      artists: artist ? [{ name: artist }] : [],
      album: '',
      durationMs: sec > 0 ? sec * 1000 : 0,
    };
    var want = relayWant(item);
    if (!want) {
      try { lgWarn('[匹配自检] 歌名解析不出键：' + title); } catch (e3) { }
      return true;
    }
    var bare = relayToSimplified(relayStripVersion(want.title)).replace(/\s+/g, ' ').trim();
    var queries = [];
    if (artist) queries.push(bare + ' ' + relayToSimplified(artist));
    if (bare && queries.indexOf(bare) < 0) queries.push(bare);
    var t0 = Date.now(), pool = [];
    try { pool = await relayQueryPool(queries, 2600, null, want, 6000); } catch (e4) { pool = []; }
    var by = {}, byTxt = [];
    for (var i = 0; i < pool.length; i++) {
      var pv = relayProviderName(pool[i].provider);
      by[pv] = (by[pv] || 0) + 1;
    }
    for (var k in by) { if (Object.prototype.hasOwnProperty.call(by, k)) byTxt.push(k + by[k]); }
    try {
      lgWarn('[匹配自检] 要找「' + want.title + '」· 艺人 ' + ((want.artists || []).join('+') || '无') +
        ' · ' + (want.ms > 0 ? Math.round(want.ms / 1000) + 's' : '无时长'));
      lgWarn('[匹配自检] 搜 ' + queries.length + ' 句（' + queries.join(' / ') + '）· 池 ' + pool.length +
        ' 条（' + (byTxt.join('/') || '全空') + '）· ' + (Date.now() - t0) + 'ms');
    } catch (e5) { }
    var scored = [], exact = 0, artistOk = 0;
    for (var j = 0; j < pool.length; j++) {
      var cand = pool[j];
      var sc = -1;
      try { sc = relayScore(want, cand); } catch (e6) { sc = -1; }
      var hit = '';
      try { hit = relayKeyHit(want.keys, relayKeys(cand.title)) || ''; } catch (e7) { hit = ''; }
      if (hit === 'exact') exact++;
      var theirA = [], aOk = false;
      try {
        theirA = relayArtistKeys((cand.artists || []).concat(cand.artistAliases || []));
        aOk = relayArtistHit(want.artists, theirA);
      } catch (e8) { aOk = false; }
      if (aOk) artistOk++;
      var diff = (want.ms > 0 && cand.ms > 0) ? Math.abs(want.ms - cand.ms) : -1;
      scored.push({ cand: cand, score: sc, hit: hit, aOk: aOk, diff: diff,
        ver: relayVersionTag(cand.title) });
    }
    scored.sort(function (a, b) { return b.score - a.score; });
    var passed = 0;
    for (var q1 = 0; q1 < scored.length; q1++) { if (scored[q1].score >= 0) passed++; }
    try {
      lgWarn('[匹配自检] 同名 exact ' + exact + ' 条 · 艺人命中 ' + artistOk + ' 条 · 过门 ' + passed + ' 条');
    } catch (e9) { }
    // 3.8.4：不给艺人时「同名」根本不算证据——《长城》这种名字不同歌手各有一首，
    // 判定会挑到别人的《长城》还报「能放」。这里必须把话说明白。
    if (!artist && exact > 1) {
      try {
        lgWarn('[匹配自检] ⚠ 没给艺人：同名 ' + exact + ' 条里可能有别的歌（同名不同曲），' +
          '下面的「能放」未必是你要的那一首；要确认请再跑一次「测匹配 歌名|艺人|时长秒」');
      } catch (eA0) { }
    }
    for (var n = 0; n < scored.length && n < 6; n++) {
      var s = scored[n];
      var why = s.score >= 0 ? ('分 ' + s.score)
        : (s.hit !== 'exact' ? ('歌名只到 ' + (s.hit || '对不上'))
          : (!s.aOk ? '艺人不是本尊'
            : (s.ver ? ('版本 ' + s.ver) : '时长/版本这类门')));
      try {
        lgWarn('[匹配自检] ' + (s.score >= 0 ? '✓' : '×') + ' ' + why + ' · ' +
          relayProviderName(s.cand.provider) + '《' + s.cand.title + '》' +
          ((s.cand.artists || []).join('+') || '无署名') + ' · ' +
          (s.cand.ms > 0 ? Math.round(s.cand.ms / 1000) + 's' : '无时长') +
          (s.diff >= 0 ? ('（差 ' + Math.round(s.diff / 1000) + 's）') : ''));
      } catch (e10) { }
    }
    var best = null;
    for (var b = 0; b < scored.length; b++) { if (scored[b].score >= 0) { best = scored[b]; break; } }
    if (!best) {
      // 3.8.7：把「最像的那条为什么不认」说清楚。以前只写一句「没有」，
      // 用户看到的却是「同名的明明有」——差在时长/署名这些门上，得点出来。
      var near = null;
      for (var nq = 0; nq < scored.length; nq++) {
        if (scored[nq].hit === 'exact') { near = scored[nq]; break; }
      }
      if (near) {
        try {
          lgWarn('[匹配自检] 结论：架子上没有同一条录音 —— 最近的一条是 ' +
            relayProviderName(near.cand.provider) + '《' + near.cand.title + '》' +
            ((near.cand.artists || []).join('+') || '无署名') + ' · ' +
            (near.cand.ms > 0 ? Math.round(near.cand.ms / 1000) + 's' : '无时长') +
            (near.diff >= 0 ? ('（差 ' + Math.round(near.diff / 1000) + 's）') : '') +
            '，署名和时长都跟这首对不上，判成另一首歌');
        } catch (e11a) { }
      } else {
        try { lgWarn('[匹配自检] 结论：架子上没有同一条录音，连同名候选都没有（不是通道的事，换源也拿不到）'); } catch (e11) { }
      }
      try { coda.ui.toast('匹配自检：平台没有这条录音'); } catch (e12) { }
      return true;
    }
    var got = null;
    // 3.8.5：wantHi 传 false 时只跑 flac 一条腿，320k/128k 根本不发——
    // 自检于是比真实播放更严格，明明能放的也报「没拿到地址」。这里跟真播一样开阶梯。
    try { got = await altStream(best.cand, Date.now() + 12000, true, want, 'exhigh'); } catch (e13) { got = null; }
    if (got && got.url) {
      // 3.8.7：没给艺人/时长时，这条只能证明「地址能出声」，证明不了「是你要的那首」。
      // 真机上「测匹配 皇后大道东」就是这么把咪咕的《皇后大道东》暗夜（别人的歌）报成「能放」的，
      // 结果播放时照样对不上。措辞必须改成「能出声 ≠ 这首」。
      var sure = !!(artist || sec);
      try {
        lgWarn('[匹配自检] 结论：' + (sure ? '能放 —— ' : '这条能出声，但没法确认是这首 —— ') +
          relayProviderName(best.cand.provider) +
          '《' + best.cand.title + '》' + ((best.cand.artists || []).join('+') || '无署名') + ' → ' +
          (got.ch || '?') + ' ' + (got.tier || '') +
          (got.kbps ? (' ' + got.kbps + 'kbps') : '') +
          (got.size ? (' · ' + (Math.round(got.size / 104857.6) / 10) + 'MB') : '') +
          (sure ? '' : '；没给艺人/时长，署名对不上也无从判断，补上再跑一次才算数'));
      } catch (e14) { }
      try { coda.ui.toast(sure ? ('匹配自检：能放（' + (got.tier || '') + '）') : '匹配自检：能出声，但未必是这首'); } catch (e15) { }
    } else {
      try {
        lgWarn('[匹配自检] 结论：认出来了但没拿到地址 —— ' + relayProviderName(best.cand.provider) +
          '《' + best.cand.title + '》· 通道 ' + relayAltNote());
      } catch (e16) { }
      try { coda.ui.toast('匹配自检：认出来了但通道没给地址'); } catch (e17) { }
    }
    return true;
  }

  // ---- 搜索框「本地收藏」（1.6.2）：看插件在本地存了多少、占多大 ----------
  // 用户输入「本地收藏」（或「本地缓存」「缓存占用」「容量」），不发搜索，
  // 只把这个插件落在本机的东西按用途算一遍：条数 + 实际占用字节（UTF-8）。
  var localCmdAt = 0;
  function utf8Bytes(str) {
    var t = String(str == null ? '' : str);
    var n = 0;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  function sizeLabel(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (Math.round(n / 102.4) / 10) + ' KB';
    return (Math.round(n / 104857.6) / 10) + ' MB';
  }
  // 用途分组：名字 → 键前缀；kind 决定「条数」怎么算
  // 只统计本插件自己的键（宿主自己的键如 __coda.deviceId 不算）
  var LOCAL_GROUPS = [
    { name: '喜欢集合', re: /^am-liked/, kind: 'liked' },
    { name: '探索货架', re: /^(am-browse|am-kwsecs|am-explore-rows)/, kind: 'sections' },
    { name: '资料库镜像', re: /^am-(lib|libpl-rows|librows|libtoast|locallib|migrated|pl-map|plcount|follow|like-watch|fav-info)/, kind: 'rows' },
    { name: '榜单缓存', re: /^am-chart/, kind: 'n' },
    { name: '歌单详情', re: /^am-pld/, kind: 'n' },
    { name: '歌单区服表', re: /^am-plsf/, kind: 'map' },
    { name: '艺人区服表', re: /^am-artsf/, kind: 'map' },
    { name: '歌手 id 记忆', re: /^am-art(:|name:)/, kind: 'map' },
    { name: '设置与账号', re: /^am-/, kind: 'n' },
  ];
  function localStatValue(key) {
    try {
      var raw = coda.storage.get(key, null);
      if (raw == null) return null;
      return typeof raw === 'string' ? raw : JSON.stringify(raw);
    } catch (e) { return null; }
  }
  var localKeySrc = 'keys';
  function localKeysAll() {
    var out = [];
    localKeySrc = 'keys';
    try {
      if (typeof coda.storage.keys === 'function') {
        var ks = coda.storage.keys() || [];
        for (var i = 0; i < ks.length; i++) if (typeof ks[i] === 'string' && ks[i]) out.push(ks[i]);
      }
    } catch (e0) { }
    if (out.length) return out;
    localKeySrc = 'probe';
    // 宿主不给枚举时的兜底：按已知前缀 + 全部区码逐个探一遍
    var pool = [];
    var sfs = Object.keys(REGION_CODES || {});
    var add = function (k) { if (pool.indexOf(k) < 0) pool.push(k); };
    ['am-liked', 'am-explore-rows', 'am-plsf', 'am-artsf', 'am-art', 'am-artname',
      'am-region', 'am-rage', 'am-cover', 'am-acctsf', 'am-membership', 'am-probe',
      'am-pl-liked', 'am-pl-pending', 'am-pending', 'am-unliked', 'am-watch'].forEach(function (b) {
      add(b + ':' + SESSION_SLOT);
      add(b);
    });
    for (var r = 0; r < sfs.length; r++) {
      ['am-browse', 'am-kwsecs', 'am-chartpl', 'am-explore-rows'].forEach(function (b) {
        add(b + ':' + SESSION_SLOT + ':' + sfs[r]);
        add(b + ':' + sfs[r]);
      });
    }
    var pldIdx = null;
    try { pldIdx = JSON.parse(coda.storage.get('am-pld-idx:' + SESSION_SLOT, 'null')); } catch (e1) { pldIdx = null; }
    if (pldIdx && pldIdx.keys && pldIdx.keys.length) {
      for (var q = 0; q < pldIdx.keys.length; q++) add(String(pldIdx.keys[q]));
    }
    for (var w = 0; w < pool.length; w++) {
      var v = localStatValue(pool[w]);
      if (v != null) out.push(pool[w]);
    }
    return out;
  }
  function localStatsLines() {
    var keys = localKeysAll();
    var total = 0;
    var fileParts = [];    // 按宿主写盘的样子拼一遍：{"键":"值",...}，这就是数据文件的总量
    var rowsOut = [];
    var used = {};
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var va = localStatValue(k);
      if (va != null) fileParts.push(JSON.stringify(k) + ':' + va);
      if (!/^am-/.test(k)) continue;   // 宿主自己的键不计入「已用」
      var v = localStatValue(k);
      if (v == null) continue;
      var bytes = utf8Bytes(k) + utf8Bytes(v);
      total += bytes;
      var gi = -1;
      for (var g = 0; g < LOCAL_GROUPS.length; g++) {
        if (LOCAL_GROUPS[g].re.test(k)) { gi = g; break; }
      }
      if (gi < 0) gi = LOCAL_GROUPS.length;
      if (!used[gi]) used[gi] = { bytes: 0, keys: 0, count: 0, items: 0 };
      used[gi].bytes += bytes;
      used[gi].keys++;
      // 条数尽量给个真实数：喜欢多少首、货架多少段、映射表多少条
      var gk = gi < LOCAL_GROUPS.length ? LOCAL_GROUPS[gi].kind : 'n';
      try {
        if (gk === 'liked') {
          var o = JSON.parse(v);
          used[gi].count += (o && o.rows && o.rows.length) || 0;
        } else if (gk === 'sections') {
          var o2 = JSON.parse(v);
          used[gi].count += (o2 && o2.sections && o2.sections.length) || 0;
        } else if (gk === 'map') {
          var o3 = JSON.parse(v);
          var m = (o3 && o3.m) || o3 || {};
          used[gi].count += m && typeof m === 'object' ? Object.keys(m).length : 0;
        } else if (gk === 'rows') {
          var o4 = JSON.parse(v);
          var rr = (o4 && o4.rows) || (Array.isArray(o4) ? o4 : null);
          used[gi].count += rr ? rr.length : 1;
        } else {
          used[gi].count += 1;
        }
      } catch (e2) { used[gi].count += 1; }
    }
    var order = [];
    for (var gx = 0; gx <= LOCAL_GROUPS.length; gx++) if (used[gx]) order.push(gx);
    order.sort(function (a, b) { return used[b].bytes - used[a].bytes; });
    for (var oi = 0; oi < order.length; oi++) {
      var gg = order[oi];
      var name = gg < LOCAL_GROUPS.length ? LOCAL_GROUPS[gg].name : '其他';
      var kind = gg < LOCAL_GROUPS.length ? LOCAL_GROUPS[gg].kind : 'n';
      var unit = kind === 'liked' ? ' 首' : kind === 'sections' ? ' 段' : (kind === 'map' || kind === 'rows') ? ' 条' : ' 项';
      rowsOut.push({
        name: name, bytes: used[gg].bytes, keys: used[gg].keys, count: used[gg].count,
        text: name + ' ' + used[gg].count + unit + ' · ' + sizeLabel(used[gg].bytes),
        log: name + ' ' + used[gg].count + unit + ' · ' + used[gg].keys + ' 个键 · ' + sizeLabel(used[gg].bytes) + '（' + used[gg].bytes + ' B）',
      });
    }
    var allBytes = fileParts.length ? utf8Bytes('{' + fileParts.join(',') + '}') : 0;
    return { total: total, keys: keys.length, rows: rowsOut, allBytes: allBytes, allKeys: keys.length };
  }
  // 容量算一遍要解析几百 KB，联想词是边打边问的：5 秒内的结果直接复用
  var localStatsCache = null;
  function localStatsCached() {
    var now = Date.now();
    if (localStatsCache && now - localStatsCache.at < 5000) return localStatsCache.st;
    var st = localStatsLines();
    localStatsCache = { at: now, st: st };
    return st;
  }
  // 认组要严：只认「组名」或「组名 + 体积」（联想词点进来的样子）。
  // 「榜单缓存 周杰伦」这种要照常搜索，不能被当成命令吃掉。
  var LOCAL_SIZE_TAIL = '\\s+\\d+(?:\\.\\d+)?\\s*(?:B|KB|MB)';
  function localGroupOf(raw) {
    var tail = new RegExp('^' + LOCAL_SIZE_TAIL + '$', 'i');
    for (var i = 0; i < LOCAL_GROUPS.length; i++) {
      var nm = LOCAL_GROUPS[i].name;
      if (raw === nm) return nm;
      if (raw.indexOf(nm) === 0 && tail.test(raw.slice(nm.length))) return nm;
    }
    return '';
  }
  // 把「544.6 KB」「已用」「总」「/」这些修饰去掉，只留命令骨架，
  // 这样联想词里那行「缓存 已用 544.6 KB / 总 557.5 KB」点进来也认。
  function localNorm(raw) {
    return String(raw || '')
      .replace(/\d+(?:\.\d+)?\s*(?:B|KB|MB|GB)\b/gi, ' ')
      .replace(/已用|剩余|总量|总容量|总|占用|共/g, ' ')
      .replace(/[\/|·｜:：]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function localStatsTake(keyword) {
    var raw = cmdStrip(keyword);
    var bare = localNorm(raw);
    // 「缓存」本身（以及旧叫法）看全部；写组名（联想词点进来的那种）只看那一组。
    // 判定要严：漫无目的地以缓存开头的词照常搜索，不能被当成命令吃掉。
    var all = bare === '缓存' ||
      /^(本地收藏|本地缓存|本地容量|缓存占用|本地占用|容量占用|存储占用|占用|容量)$/.test(raw);
    var only = all ? '' : localGroupOf(bare);
    if (!all && !only) return false;
    if (Date.now() - localCmdAt < 2000) return true;
    localCmdAt = Date.now();
    var st = null;
    try { st = localStatsLines(); } catch (e) { st = null; }
    if (!st) {
      try { coda.ui.toast('缓存：读取失败'); } catch (e1) { }
      return true;
    }
    var likedRow = null;
    var rowOnly = null;
    for (var i = 0; i < st.rows.length; i++) {
      if (st.rows[i].name === '喜欢集合') likedRow = st.rows[i];
      if (only && st.rows[i].name === only) rowOnly = st.rows[i];
    }
    try {
      lgWarn('缓存（只读统计，不动数据）：共 ' + st.keys + ' 个键 · 已用 ' + sizeLabel(st.total) + '（' + st.total + ' B）· 枚举方式 ' + localKeySrc);
      for (var j = 0; j < st.rows.length; j++) lgWarn('缓存：' + st.rows[j].log);
    } catch (e2) { }
    // 只看某一组（联想词点进来）：一句话说清，不用再等第二句
    if (only) {
      var oneKind = 'n';
      for (var g3 = 0; g3 < LOCAL_GROUPS.length; g3++) if (LOCAL_GROUPS[g3].name === only) oneKind = LOCAL_GROUPS[g3].kind;
      var oneUnit = oneKind === 'liked' ? ' 首' : oneKind === 'sections' ? ' 段' : (oneKind === 'map' || oneKind === 'rows') ? ' 条' : ' 项';
      var one = rowOnly ? (rowOnly.name + ' ' + rowOnly.count + oneUnit + ' · ' + sizeLabel(rowOnly.bytes) + ' · ' + rowOnly.keys + ' 个键') : (only + ' 目前是空的');
      try { coda.ui.toast('缓存｜' + one); } catch (e3) { }
      return true;
    }
    // 第一句：已用 / 总，一眼看清占了多少；1.4 秒后只补占用最多的三组 + 其余合计
    var head = '缓存｜已用 ' + sizeLabel(st.total) + ' · ' + st.keys + ' 个键';
    var tailBytes = 0;
    var detail = [];
    for (var m = 0; m < st.rows.length; m++) {
      if (detail.length < 3) detail.push(st.rows[m].name + ' ' + sizeLabel(st.rows[m].bytes));
      else tailBytes += st.rows[m].bytes;
    }
    var tailTxt = tailBytes ? ' · 其余 ' + (st.rows.length - 3) + ' 组 ' + sizeLabel(tailBytes) : '';
    try { coda.ui.toast(head); } catch (e4) { }
    setTimeout(function () {
      try { coda.ui.toast((detail.length ? detail.join(' · ') : '缓存是空的') + tailTxt); } catch (e5) { }
    }, 1400);
    return true;
  }

  // ---- 搜索框联想词（1.6.3）-----------------------------------------------
  // 打「菜单」→ 联想词直接列出全部可点的指令；打「换区」→ 列出区名；
  // 边打边给只认前缀（搜「开不了口」不会被「开狂暴」抢走），且这类联想不发网络。
  // 2.6.0：模糊、QQ 登录两条都退休了，联想词里不再列，免得点了只回一句「已停用」
  var CMD_SUGGEST_WORDS = ['菜单', '换区', '跟随', '开狂暴', '关狂暴', '同步资料库', '缓存'];
  var REGION_SUGGEST_TERMS = (function () {
    var out = [];
    var seen = {};
    var push = function (label, code) {
      if (!label || seen[code]) return;
      seen[code] = 1;
      out.push({ text: label, code: code });
    };
    var COMMON = [['国区', 'cn'], ['港区', 'hk'], ['台区', 'tw'], ['日区', 'jp'], ['韩区', 'kr'], ['美区', 'us'],
      ['英区', 'gb'], ['澳区', 'au'], ['加区', 'ca'], ['新区', 'sg'], ['马区', 'my'], ['泰区', 'th']];
    for (var i = 0; i < COMMON.length; i++) push(COMMON[i][0], COMMON[i][1]);
    for (var code in REGION_CODES) {
      if (!Object.prototype.hasOwnProperty.call(REGION_CODES, code) || seen[code]) continue;
      var best = '';
      for (var zh in REGION_ZH) {
        if (REGION_ZH[zh] !== code || !/区$/.test(zh)) continue;
        if (!best || zh.length < best.length) best = zh;
      }
      push(best || REGION_LABELS[code] || code.toUpperCase(), code);
    }
    return out;
  })();

  function commandSuggestTerms(raw, limit) {
    var s = cmdStrip(raw);
    if (!s) return null;
    var low = s.toLowerCase();
    var cap = numOr(limit, 10);
    if (cap <= 0) cap = 10;
    var hits = [];
    // 1) 输入「缓存」：联想词直接把各块占用摆出来
    if (/^(缓存|缓存占用|占用|容量)$/.test(s)) {
      var st0 = null;
      try { st0 = localStatsCached(); } catch (e0) { st0 = null; }
      if (!st0) return null;
      var chips = ['缓存 已用 ' + sizeLabel(st0.total)];
      var sorted = st0.rows.slice(0);
      sorted.sort(function (a, b) { return b.bytes - a.bytes; });
      for (var ci = 0; ci < sorted.length && chips.length < Math.min(cap, 8); ci++) {
        if (!(sorted[ci].bytes > 0)) continue;
        chips.push(sorted[ci].name + ' ' + sizeLabel(sorted[ci].bytes));
      }
      return cmdChips(chips);
    }
    // 2) 输入「菜单 / 帮助」：联想词直接列全部指令，点一条即用（2.0.4 口径；
    //    1.8.5 基线里是「菜单 1 内容区」那种编号目录，点进去还得再点一次，回滚带回来了）
    if (/^(菜单|教程|帮助)$/.test(s)) {
      var rageC = false;
      try { rageC = !!rageOn(); } catch (eRC) { }
      // 3.7.8：开关类只留还起作用的那个——狂暴，按当前状态反着给
      var cmdChipsOut = ['换区', '跟随', rageC ? '关狂暴' : '开狂暴', '同步资料库', '缓存'];
      return cmdChips(cmdChipsOut.slice(0, Math.min(cap, 8)));
    }
    // 输入「指令 / 命令」：只列现在能用的（狂暴/模糊按当前开关反着给一项）
    if (/^(指令|命令)$/.test(s)) {
      var rageNow2 = false;
      try { rageNow2 = !!rageOn(); } catch (e1) { }
      var menuOut = ['换区', (rageNow2 ? '关狂暴' : '开狂暴'), '同步资料库', '缓存'];
      return cmdChips(menuOut.slice(0, Math.min(cap, 8)));
    }
    // 2) 输入「换区」：给区名
    if (/^(换区|区服|区名|切区)$/.test(s)) {
      var all = ['跟随'];
      for (var r = 0; r < REGION_SUGGEST_TERMS.length && all.length < cap; r++) all.push(REGION_SUGGEST_TERMS[r].text);
      return cmdChips(all);
    }
    // 3) 边打边给：只认前缀；单个字太容易误伤（打「开」是在搜开心），不摆联想
    if (s.length < 2) return null;
    // 已经点过某条容量（缓存 544.3 KB / 探索货架 238.6 KB）就别再摆一遍同样的词
    var bareS = localNorm(s);
    if (localGroupOf(bareS) || bareS === '缓存') return null;
    for (var i = 0; i < CMD_SUGGEST_WORDS.length && hits.length < cap; i++) {
      if (CMD_SUGGEST_WORDS[i].indexOf(s) === 0) hits.push(CMD_SUGGEST_WORDS[i]);
    }
    if (s.charAt(0) === '/') {
      for (var c in REGION_CODES) {
        if (!Object.prototype.hasOwnProperty.call(REGION_CODES, c)) continue;
        if (('/' + c).indexOf(low) === 0 && hits.length < cap) hits.push('/' + c);
      }
    } else {
      for (var gi2 = 0; gi2 < LOCAL_GROUPS.length && hits.length < cap; gi2++) {
        if (LOCAL_GROUPS[gi2].name.indexOf(s) === 0) hits.push(LOCAL_GROUPS[gi2].name);
      }
      for (var t = 0; t < REGION_SUGGEST_TERMS.length && hits.length < cap; t++) {
        if (REGION_SUGGEST_TERMS[t].text.indexOf(s) === 0) hits.push(REGION_SUGGEST_TERMS[t].text);
      }
    }
    if (!hits.length) return null;
    var at = hits.indexOf(s);
    if (at > 0) { hits.splice(at, 1); hits.unshift(s); }
    return cmdChips(hits);
  }

  var libSyncAt = 0;
  function libSyncTake(keyword) {
    var raw = cmdStrip(keyword);
    if (!/^(同步资料库|资料库同步|重建资料库|刷新资料库|同步歌单|重建歌单)$/.test(raw)) return false;
    if (Date.now() - libSyncAt < 3000) return true;
    libSyncAt = Date.now();
    try {
      plGoneLoad();
      plGone = {};
      plGoneSave();
    } catch (e) { }
    try { plDetailCache = {}; plDetailKeys = []; } catch (e2) { }
    try { libDirectCache = null; libDirectAt = 0; libDiagAt = 0; } catch (e3) { }
    try { libPlIndex = null; libPlRowsCache = null; } catch (e4) { }
    try { pl404Miss = {}; } catch (e5) { }
    try { coda.ui.toast('正在同步：歌单 + 收藏对账…'); } catch (e6) { }
    var pSongs = Promise.resolve().then(function () { return libraryPlaylistIndex(true); }).then(function (idx) {
      return (idx && idx.list) ? idx.list.length : 0;
    });
    var pFav = favoritesReconcile().catch(function () { return null; });
    Promise.all([pSongs, pFav]).then(function (r) {
      var n = r[0] || 0;
      var fav = r[1];
      var msg = '已重建 ' + n + ' 个歌单';
      if (fav) {
        msg += ' · 收藏云端 ' + fav.cloud + ' 首';
        if (fav.up) msg += '（上行 ' + fav.up + '）';
        if (fav.down) msg += '（下行 ' + fav.down + '）';
        if (fav.mapped) msg += '（认回 ' + fav.mapped + '）';
        if (fav.failed) msg += '（' + fav.failed + ' 首没写进）';
        msg += ' · ' + (fav.ms / 1000).toFixed(1) + ' 秒';
      }
      try { lgWarn('AM 资料库：手动同步完成 ' + msg); } catch (e) { }
      try { coda.ui.toast(msg); } catch (e2) { }
    }).catch(function (e) {
      try { coda.ui.toast('重建失败：' + ((e && e.message) || '')); } catch (e2) { }
    });
    return true;
  }

  var __getUserPlaylists = __lib.getUserPlaylists;
  __lib.getUserPlaylists = async function () {
    var remote = [], remoteErr = null;
    try { remote = (await __getUserPlaylists.call(this)) || []; }
    catch (e) {
      remoteErr = e;
      if (e && e.code === 'auth-required') throw e;
      try { lgWarn('AM 资料库：Apple 侧读取失败，改用本地收藏 ' + ((e && e.message) || '')); } catch (e2) { }
    }
    // 1.3.6：宿主列表可能少给（刚换区 / 资料库刚变 / 分页），直连 Apple 再取一次做并集
    if (!remoteErr) {
      try {
        var mirPids = {}, hasMirPid = false;
        var dMir = localLibData();
        for (var km in dMir.pl) {
          var pm0 = String((dMir.pl[km] || {}).pid || '');
          if (pm0.indexOf('p.') === 0) { mirPids[pm0] = 1; hasMirPid = true; }
        }
        var remIds0 = {}, missAny = false;
        for (var rm0 = 0; rm0 < remote.length; rm0++) {
          var id0 = String((remote[rm0] && remote[rm0].id) || '');
          if (id0) remIds0[id0] = 1;
        }
        if (hasMirPid) {
          for (var kp in mirPids) { if (!remIds0[kp]) { missAny = true; break; } }
        }
        // 只有「本地有、宿主却没说」或宿主干脆给空时才多打一次，平时不白花请求
        if ((missAny || !remote.length) && localKnownMember() === true) {
          var extra = await remoteLibraryPlaylists(missAny).catch(function () { return []; });
          extra = remoteLibFilterOwn(extra);
          var addedUp = 0;
          for (var ex = 0; ex < extra.length; ex++) {
            var exd = String(extra[ex].id || '');
            if (!exd || remIds0[exd]) continue;
            remIds0[exd] = 1;
            remote.push(extra[ex]);
            addedUp++;
          }
          if (addedUp) lgWarn('AM 资料库：直连 Apple 补上宿主漏报的 ' + addedUp + ' 个歌单（Apple 侧 ' + extra.length + ' 个）');
        }
        // 诊断行：三个数一对，谁少了一眼看得出来（60 秒最多一条）
        if (Date.now() - libDiagAt > 60000) {
          libDiagAt = Date.now();
          var mirN = 0;
          for (var kn in dMir.pl) { if (dMir.pl[kn]) mirN++; }
          lgWarn('AM 资料库：账号 ' + acctId() + ' · Apple 侧 ' + remote.length + ' 个 · 本地镜像 ' + mirN + ' 个');
        }
      } catch (e) { }
    }
    // 1.8.3：会员期把资料库镜像进本地，并顺手把非会员期攒的收藏推上 Apple
    if (!remoteErr) {
      // 云端列表里又出现 = 它在 Apple 侧活着（用户可能在原版里重新收藏了），撤掉「已删除」标记，
      // 否则 7 天内都会被过滤掉、卡片永远不回来。
      try {
        for (var ri0 = 0; ri0 < remote.length; ri0++) {
          var rid0 = String((remote[ri0] && remote[ri0].id) || '');
          if (rid0) plMarkBack(rid0);
          // 标记既可能挂在 p.xxx 上、也可能挂在目录 id 上（1.3.5 之前两种都写过），
          // 只撤一种就会出现「Apple 里明明还有、卡片被 7 天标记挡着不回来」
          var rcat0 = localPlKeyOf(remote[ri0]);
          if (rcat0) plMarkBack(rcat0);
        }
      } catch (e) { }
      try { await localMirrorPlaylists(remote); } catch (e) { }
      try { Promise.resolve().then(localMigrateToCloud).catch(function () { }); } catch (e) { }
    }
    // 先对 Apple 侧列表去重：同一条歌单在不同区服会带不同语言名和不同目录 id，
    // 只比 id 会两张卡都留着。非会员走「只剩 remote」那条路时也要能并掉。
    remote = plDedupeSameContent(remote);
    var localRows = localPlaylistRows();
    var favRow = localFavRow();
    // 1.1.8：0 首的本地歌单先在前台补一次（最多等 2.5 秒），这样本次刷新卡片就是真实首数；
    // 没赶上就留给后台那一次，下次刷新再显示。
    try {
      var plWaits = [];
      for (var le = 0; le < localRows.length; le++) {
        var ld = (localRows[le] && localRows[le].data) || {};
        if (!ld.catalogId) continue;
        if (Number(localRows[le].trackCount) > 0) continue;
        var pr = localPlEnrich(ld.catalogId);
        if (pr && pr.then) plWaits.push(pr.catch(function () { }));
      }
      if (plWaits.length) {
        await Promise.race([Promise.all(plWaits), sleepMs(2500)]);
        localRows = localPlaylistRows();
      }
    } catch (e) { }
    if (!localRows.length && !favRow) {
      if (remoteErr) throw remoteErr;
      // 本地镜像为空时以前直接 return remote，把并卡和「卡名跟区服走」整段跳过了
      // （Mac 这类没有本地镜像的账号就是这样，改名一直没跑）。这里也走一遍。
      var outR = plDedupeSameContent(remote.slice());
      try { plNamesApply(outR); plNamesKick(outR); } catch (eNm0) { }
      return outR;
    }
    var seenCat = {}, seenId = {}, seenTitle = {};
    for (var i = 0; i < remote.length; i++) {
      var rc = localPlKeyOf(remote[i]);
      if (rc) seenCat[rc] = 1;
      if (remote[i] && remote[i].id) seenId[String(remote[i].id)] = 1;
      var rt = String((remote[i] && remote[i].title) || '').trim().toLowerCase();
      if (rt) seenTitle[rt] = 1;
    }
    var out = remote.slice();
    var added = 0;
    for (var j = 0; j < localRows.length; j++) {
      var one = localRows[j];
      var oc = String((one.data && one.data.catalogId) || '');
      if (oc && seenCat[oc]) continue;
      if (one.id && seenId[one.id]) continue;
      var lt = String(one.title || '').trim().toLowerCase();
      if (lt && seenTitle[lt]) continue;
      if (oc) seenCat[oc] = 1;
      out.push(one);
      added++;
    }
    // 「喜爱歌曲」：Apple 那边没有这条时（非会员），用本地喜欢列表顶一条，
    // 否则音乐库里一首喜欢的歌都点不进去。放在最前面，和会员账号的位置一致。
    if (favRow) {
      var hasFav = false;
      for (var f = 0; f < remote.length; f++) {
        var ft = String((remote[f] && remote[f].title) || '');
        if (/喜爱|喜欢|favorite|favourite|liked/i.test(ft)) { hasFav = true; break; }
      }
      if (!hasFav) out.unshift(favRow);
    }
    out = plDedupeSameContent(out);
    // 1.7.3：卡名跟当前内容区服走（数据来自上面那层按区服取好的缓存；没查过的排后台）
    try { plNamesApply(out); plNamesKick(out); } catch (eNm) { }
    if (added) {
      try { lgWarn('AM 资料库：本地收藏补 ' + added + ' 个歌单（共 ' + out.length + '）'); } catch (e) { }
    }
    return out;
  };

  var __createPlaylist = __mt.createPlaylist;
  __mt.createPlaylist = async function (name, isPrivate) {
    if (localKnownMember() === false) {
      var made = localOwnCreate(name);
      localToast('已在本地新建歌单');
      return made;
    }
    try {
      return await __createPlaylist(name, isPrivate);
    } catch (e) {
      if (!localFallbackAllowed(e)) throw e;
      var made2 = localOwnCreate(name);
      localToast('已在本地新建歌单');
      return made2;
    }
  };

  var __updatePlaylistTracks = __mt.updatePlaylistTracks;
  __mt.updatePlaylistTracks = async function (pl, songs, adding) {
    var pid = String(keyOf(pl) || '');
    if (pid.indexOf(LOCAL_OWN_PREFIX) === 0) { localOwnTracks(pl, songs, adding); return; }
    return await __updatePlaylistTracks(pl, songs, adding);
  };

  var __renamePlaylist = __mt.renamePlaylist;
  __mt.renamePlaylist = async function (pl, name) {
    var pid = String(keyOf(pl) || '');
    if (pid.indexOf(LOCAL_OWN_PREFIX) === 0) return localOwnRename(pl, name);
    return await __renamePlaylist(pl, name);
  };

  var __deletePlaylist = __mt.deletePlaylist;
  __mt.deletePlaylist = async function (pl) {
    var pid = String(keyOf(pl) || '');
    if (pid.indexOf(LOCAL_OWN_PREFIX) === 0) { localOwnDelete(pl); return; }
    return await __deletePlaylist(pl);
  };

  var __getPlaylistDetail = __catCap.getPlaylistDetail;
  __catCap.getPlaylistDetail = async function (pl) {
    var id = String(keyOf(pl) || '');
    if (id === LOCAL_FAV_ID) {
      var fr = localFavRow();
      if (!fr) throw coda.sources.error('not-found', '本地还没有喜欢的歌');
      return { playlist: fr, songs: localLikedSongRows(), isLiked: false, isSubscribed: true, isOwned: false };
    }
    if (id.indexOf(LOCAL_OWN_PREFIX) === 0) return localOwnDetail(id);
    if (id.indexOf(LOCAL_PL_PREFIX) === 0) {
      var cat = id.slice(LOCAL_PL_PREFIX.length);
      var out = null;
      try {
        out = await __getPlaylistDetail.call(this, { id: 'pl.' + cat, data: { catalogId: cat } });
      } catch (e) {
        try { lgWarn('AM 本地歌单：目录取不到，用本地记录 ' + cat + ' ' + ((e && e.message) || '')); } catch (e2) { }
        // 1.8.6：会员期这条本地歌单在 Apple 目录里已经 404（原版删了 / 下架），说明收藏源已不存在，
        // 本地镜像跟着清掉，别在音乐库里留一张 0 首的空卡片。
        if (localKnownMember() === true && /404/.test(String((e && e.message) || ''))) {
          // 只认「它自己区服也 404」。没学到来源区服时不再一律保留（那就是 0 首死卡的来源），
          // 而是轮换区服问一遍真身：认出来就记下来源区服，全 404 才进「连中两次」的清理。
          if (!catSfGet(cat)) {
            var pu = { sf: '', gone: false };
            try { pu = await plTruthProbe(cat, '', 2200); } catch (ep) { pu = { sf: '', gone: false }; }
            if (pu && pu.sf) {
              try { lgWarn('AM 本地歌单：' + cat + ' 在 ' + pu.sf + ' 区还在，记下来源区服'); } catch (e4a) { }
            } else if (!pu || !pu.gone) {
              try { lgWarn('AM 本地歌单：' + cat + ' 404 且区服不明，先保留卡片'); } catch (e4) { }
            } else {
              var strikeU = pl404Strike(cat);
              if (strikeU < 2) {
                try { lgWarn('AM 本地歌单：' + cat + ' 各区都 404（第 ' + strikeU + ' 次），先留着卡片'); } catch (e4b) { }
              } else {
                try {
                  plMarkGone(id);
                  plMarkGone(cat);
                  var pmU = plMapAll(), pkU;
                  for (pkU in pmU) { if (String(pmU[pkU]) === cat) { plMarkGone(pkU); break; } }
                  localPlDropMirror(cat);
                  lgWarn('AM 本地歌单：' + cat + ' 各区连续 404，清掉本地收藏');
                } catch (e4c) { }
              }
            }
          } else {
            var strikeN = pl404Strike(cat);
            if (strikeN < 2) {
              try { lgWarn('AM 本地歌单：' + cat + ' 在 ' + catSfGet(cat) + ' 区 404（第 1 次），先留着卡片'); } catch (e5) { }
            } else {
              try {
                plMarkGone(id);
                plMarkGone(cat);
                var pmAll = plMapAll(), pk;
                for (pk in pmAll) { if (String(pmAll[pk]) === cat) { plMarkGone(pk); break; } }
                localPlDropMirror(cat);
                lgWarn('AM 本地歌单：' + cat + ' 在 ' + catSfGet(cat) + ' 区连续 404，清掉本地收藏');
              } catch (e3) { }
            }
          }
        }
      }
      if (out && out.playlist) {
        pl404Clear(cat);
        out.playlist.id = id;
        out.playlist.data = out.playlist.data || {};
        out.playlist.data.catalogId = cat;
        out.playlist.isLiked = false;
        out.playlist.isSubscribed = true;
        out.isLiked = false;
        out.isSubscribed = true;
        out.isOwned = false;
        return out;
      }
      var d = localLibData();
      var e0 = d.pl[cat];
      if (!e0) throw coda.sources.error('not-found', '这个歌单不在本地收藏里');
      var row = localPlObject(e0);
      return { playlist: row, songs: [], isLiked: false, isSubscribed: true, isOwned: false };
    }
    var res = null;
    try {
      res = await __getPlaylistDetail.call(this, pl);
    } catch (eL) {
      // 1.8.6：会员期去读一个 Apple 已经删掉的资料库歌单（404），说明原版里确实没了。
      // 记住它、并把本地镜像那条一起删掉，音乐库里就不会再挂着点进去空的幽灵卡片。
      var emL = String((eL && eL.message) || '');
      var goneL = /404/.test(emL) || (eL && eL.code === 'not-found') || /不在你的资料库/.test(emL);
      if (id.indexOf('p.') === 0 && goneL && localKnownMember() === true) {
        if (pl404Strike(id) < 2) {
          try { lgWarn('AM 资料库：' + id + ' 404（第 1 次），先留着镜像'); } catch (e6) { }
        } else {
          try {
            plMarkGone(id);
            localPlDropMirror(id);
            lgWarn('AM 资料库：' + id + ' 在 Apple 侧已删除，清掉本地镜像');
          } catch (e) { }
        }
      }
      // 1.3.6：会员期 404 就是真没了，别拿本地镜像伪造一份详情（宿主点进去会以为还在）；
      // 只有非会员 / 会员过期读不到目录时，才用本地记录兜住卡片。
      if (goneL && localKnownMember() === true) throw eL;
      // 1.8.3：会员期镜像下来的 p.xxx 歌单，过期后 Apple 读不到，用本地记录兜住卡片
      var dL = localLibData();
      var eL0 = id ? dL.pl[id] : null;
      if (!eL0) throw eL;
      var rowL = localPlObject(eL0);
      return { playlist: rowL, songs: [], isLiked: false, isSubscribed: true, isOwned: false };
    }
    try {
      if (res && res.playlist && localPlHas(res.playlist)) {
        res.playlist.isSubscribed = true;
        res.isSubscribed = true;
      }
      // 3.7.3：「喜爱歌曲」歌单页以前只列服务端曲目，本机收藏的跨区曲目（账号区目录里没有
      // 这只录音）永远进不去，用户点开歌单看到首数没变，就会认为「加入收藏失败」。
      // 这里把补偿表里标了 local 的那几条并进详情列表，并把首数补上。
      if (res && res.playlist && Array.isArray(res.songs)) {
        var favIdNow = '';
        try { favIdNow = String((favCache && favCache.info && favCache.info.id) || ''); } catch (eFI) { favIdNow = ''; }
        if (isFavLibraryRow(id, res.playlist.title, favIdNow)) {
          var mergedL = appendLocalOnlyRows(res.songs);
          if (mergedL && mergedL.added > 0) {
            res.songs = mergedL.rows;
            // 宿主传进来的这份歌单对象可能已经带着资料库列表补过的曲目数（3.7.4 的卡片补数），
            // 一律取「合并后实际条数」和「已有数」的较大值，不做加法，免得 45 又加成 46。
            try {
              res.playlist.trackCount = Math.max(Number(res.playlist.trackCount || 0), res.songs.length);
            } catch (eTC) { }
            lgWarn('AM 收藏：喜爱歌曲歌单页补上 ' + mergedL.added + ' 首本机收藏（服务端没有这几条' +
              (mergedL.localLib ? ' · 其中本地库常驻 ' + mergedL.localLib + ' 首' : '') + '）');
          }
        }
      }
    } catch (e) { }
    return res;
  };

  // 自检一行：宿主是不是真把这个插件加载起来了。清单声明的来源 id 和代码注册的对不上时，
  // 宿主只回一句 "Source … is not declared in plugin.json" 就整插件不加载，别处看不出痕迹。
  coda.log.info('插件已加载');

  // 4.6.6：启动就把上次落盘的取流地址读回来（异步、失败无所谓），这样重启后
  // 点第一首重播过的歌，不用再走「搜 4 秒 + 验活」那一轮。
  if (typeof setTimeout === 'function') {
    setTimeout(function () { try { relayDiskLoad(); } catch (ePD) { } }, 80);
  }

  // 启动后先把店面缓存焐上：搜索和首页取数都要先知道店面 id，不预热的话
  // 每次冷启动第一次搜索都要白等 0.4~0.8 秒。失败了无所谓，真正用到时
  // storefront() 自己会再取一次。
  if (typeof setTimeout === 'function' && hasSession()) {
    setTimeout(function () {
      try { storefront().catch(function () { return ''; }); } catch (e) { /* 预热失败无所谓 */ }
    }, 300);
  }
  // 5.0.2：探索页排行榜「转圈」的一半在用户点进去之前就做掉。启动 2.2 秒后（避开首屏抢带宽）
  // 把落盘的榜单读回来，并把前 4 张卡的预览在后台车道先拉好，第一次进探索基本是现成的。
  if (typeof setTimeout === 'function' && hasSession()) {
    setTimeout(function () {
      (async function () {
        try {
          var bsf = await storefront();
          var bkey = 'am-charts-top:' + SESSION_SLOT + ':' + bsf;
          var bsaved = JSON.parse(coda.storage.get(bkey, 'null'));
          if (bsaved && bsaved.rows && bsaved.rows.length && Date.now() - (bsaved.at || 0) < 6 * 60 * 60 * 1000) {
            warmToplistPreviews(bsaved.rows);
          }
        } catch (eBW) { /* 预热失败无所谓，真正进探索时会自己取 */ }
      })();
    }, 2200);
  }

  // 1.2.0：本地账里还是 0 首的歌单，启动后就先补一遍，免得每次冷启动第一屏都是「0 首」
  if (typeof setTimeout === 'function') {
    setTimeout(function () {
      try {
        var wrows = localPlaylistRows();
        for (var wi = 0; wi < wrows.length; wi++) {
          var wc = String((wrows[wi].data || {}).catalogId || '');
          if (!wc || Number(wrows[wi].trackCount) > 0) continue;
          try { localPlEnrich(wc); } catch (e) { }
        }
      } catch (e) { }
    }, 600);
  }
};
