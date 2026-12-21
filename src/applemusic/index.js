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
var PLUGIN_VERSION = '4.5.0';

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
      try { coda.log.warn('AM 收藏：本机收藏自愈 ' + healed + ' 条（补偿表还在，本地库那一行丢了或掉了标记）'); } catch (e4) { }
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
          try { coda.log.warn('AM 收藏：本机收藏 ' + (p.cat || p.id || '') + ' 已出现在服务端列表，转正'); } catch (ePL) { }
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
        coda.log.warn('AM 收藏：' + p.cat + ' 评分已清（官方 App 取消），跟着取消');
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
        coda.log.warn('AM 收藏：' + (st === true
          ? 'Apple 把 ' + p.cat + ' 从喜爱歌曲掉了（评分仍在），已补回'
          : 'Apple 把 ' + p.cat + ' 的喜欢一起清了，已补回一次') + '（第 ' + p.tries + ' 次）');
        if (p.tries >= WATCH_TRIES) coda.log.warn('AM 收藏：' + p.cat + ' 补了 ' + p.tries + ' 次仍掉，停止自动补');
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

  async function ratingsFor(rows) {
    var ids = [];
    var seen = {};
    for (var i = 0; i < (rows || []).length; i++) {
      var id = keyOf(rows[i]);
      if (id && !seen[id]) { seen[id] = 1; ids.push(id); }
    }
    if (!ids.length || !hasSession()) return {};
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
          if (e && String(e.message).indexOf('HTTP 400') === 0) ratingDenied[kind] = true;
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
          coda.log.warn('AM 收藏：新建歌单失败', e && e.code, e && e.message);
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
        coda.log.warn('AM 收藏：读 / 建收藏歌单失败 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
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
      coda.log.warn('AM 收藏：资料库搜索失败 ' + (e && e.message));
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
      coda.log.warn('AM 歌单收藏：按歌单名认目录 id 失败 ' + t + ' ' + (e && e.message));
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
          coda.log.warn('AM 收藏：评分 body#' + (b + 1) + ' 被拒 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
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
      coda.log.warn('AM 收藏：按歌名认回目录 id ' + bySearch);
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
        coda.log.warn('AM 收藏：' + (liked ? 'like ' : 'unlike ') + cat + ' · ' +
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
    coda.log.warn('AM 收藏：这个账号的评分写入口被 Apple 关掉了，之后点星直接走 favorites（每次省一跳）');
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
    coda.log.warn('AM 收藏：这次写入没成（限流/网络），已记下意图 ' + (on ? '加 ' : '取消 ') + k + '，恢复后自动补写');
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
          coda.log.warn('AM 收藏：补写放弃 ' + k + ' ' + (e && e.message));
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
          coda.log.warn('AM 收藏：' + refs[i].type + ':' + refs[i].id + ' 写入失败 ' + (e && e.message));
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
      if (ratingsClosed()) {
        fav = await favoriteIds().catch(function () { return null; });
      } else {
        var both = await Promise.all([
          ratingsFor(songs).catch(function () { return {}; }),
          favoriteIds().catch(function () { return null; }),
        ]);
        map = both[0] || {};
        fav = both[1] || null;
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
  function paceGapMs() { return paceCold() ? PACE_GAP_COLD : PACE_GAP; }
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
  var throttleTold = false;
  var throttleTimer = null;
  var throttleHits = 0;         // 2.4.28：这一段时间里连续吃了几次 429
  var throttleLastAt = 0;       // 上一次 429 的时间，用来做衰减

  async function apiOnce(path, opts) {
    if (throttleUntil && Date.now() < throttleUntil) {
      throw coda.sources.error('network', 'Apple 限流冷却中，稍后重试');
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
        coda.log.warn('AM auth', res.status, path);   // 没凭证时的 401 不是过期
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
          coda.log.warn('AM 资料库：当前账号没有 CloudLibrary 权限（未订阅 Apple Music 或地区不支持），资料库相关入口本次为空；换成有订阅的账号重新登录才会恢复');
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
        throttleHits = Math.min(5, throttleHits + 1);
        var waitSec = 30 + (throttleHits - 1) * 20;
        throttleUntil = Date.now() + waitSec * 1000;
        if (!throttleTold) {
          throttleTold = true;
          coda.log.warn('AM 限流 429：Apple 返回请求过多，' + waitSec + ' 秒内只读缓存，不再打网络' +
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
              try { coda.log.warn('AM 限流已连续 ' + throttleHits + ' 次，这次不再自动重取；稍后手动下拉刷新即可'); } catch (eL2) { }
              return;
            }
            setTimeout(function () {
              try { coda.log.warn('AM 限流冷却结束，请宿主重新取一遍内容'); } catch (eLog) { }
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
          coda.log.warn('AM request failed', res.status, path, body);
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
  async function artistSongs(id, limit, offset) {
    var want = numOr(limit, 20);
    var start = numOr(offset, 0);
    var rows = [];
    while (rows.length < want) {
      var page = Math.min(want - rows.length, 20);
      if (page <= 0) break;
      var json = await catalogFetch('artists/' + id + '/songs', '', {
        limit: String(page),
        offset: String(start + rows.length),
      });
      var batch = dataList(json);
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
    var head = detailLockOn() ? ['cn', hint, sf] : [sf, hint, 'cn'];
    head.concat(['us']).forEach(function (x) {
      if (x && order.indexOf(x) < 0) order.push(x);
    });
    if (isArtist) {
      for (var af = 0; af < ART_SF_FALLBACK.length; af++) {
        var one = ART_SF_FALLBACK[af];
        if (order.indexOf(one) < 0) order.push(one);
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
          // 2.4.26：锁国区时国区排第一，落到别人身上就说明国区没有这条，留一行给日志
          if (detailLockOn() && order[i] !== CN_SF) {
            try { coda.log.warn('AM 详情锁国区：' + kindSegment + (id ? (' ' + id) : '') + ' 国区没有，用 ' + order[i]); } catch (eLk6) { }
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
          return parsed;
        }
        // 401/403 是会话问题，换成别的店面也没用，直接让宿主提示重新登录
        if (res.status === 401 || res.status === 403) {
          throw coda.sources.error('auth-required', 'Apple Music 登录已过期，请重新登录');
        }
        last = coda.sources.error('network', 'HTTP ' + res.status);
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
  var CMD_ONLY_RE = /^(菜单|教程|菜单\s*[1-9]|教程\s*[1-9]|指令|命令|指令列表|命令列表|菜单列表|帮助菜单|玩法|帮助|换区|区服|区服列表|换区列表|换区帮助|区服帮助|换区命令|切区|区名|跟随|开狂暴|关狂暴|狂暴开关|狂暴模式|开翻唱|关翻唱|翻唱开关|翻唱兜底|开模糊|关模糊|模糊开关|模糊匹配|翻唱模糊|同步资料库|资料库同步|重建资料库|刷新资料库|同步歌单|重建歌单|缓存|缓存占用|占用|容量|本地收藏|本地缓存|本地容量|存储占用|本地占用|容量占用|qq登录|登录qq|qq音乐登录|qq扫码登录|扫码登录qq|登录qq音乐|qq登录页|qq状态|qq登录状态|qq账号|qqid|退出qq|qq退出|qq登出|清除qq|qq清除|qq注销)$/;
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
    try { coda.log.warn('[区服] 内容区=' + (after || '跟随账号') + '（搜索前缀）'); } catch (e) { }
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

  async function storefront() {
    regionLoad();
    if (REGION_OVERRIDE) return REGION_OVERRIDE;      // 2.0.0：搜索前缀指定过区服就以它为准
    if (FORCE_STOREFRONT) return FORCE_STOREFRONT;
    if (storefrontCache) return storefrontCache;
    if (!hasSession()) return guessedStorefront();   // 没登录就没有账号地区，别去撞 401
    // 1.6.6 提速：账号地区一次登录只可能变一次，没必要每次冷启动都花 0.5 秒去问。
    // 上次的答案存进插件存储，24 小时内先用着；真答案在后台悄悄核对一次。
    if (!storefrontLoaded) {
      storefrontLoaded = true;
      try {
        var saved = JSON.parse(coda.storage.get(storefrontPersistKey(), 'null'));
        if (saved && saved.id && Date.now() - (saved.at || 0) < STOREFRONT_TTL_MS) {
          storefrontCache = String(saved.id);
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
          try { coda.storage.set(storefrontPersistKey(), JSON.stringify({ id: id, at: Date.now() })); } catch (e) { }
          return id;
        }
      } catch (e) {
        // 网络抖一下不该把整场会话锁死在某个区（内容会全套 404）：失败只兜底这一次，不写缓存
      } finally {
        storefrontInflight = null;
      }
      return storefrontCache || guessedStorefront();
    })();
    return storefrontInflight;
  }

  // ---- mapping -------------------------------------------------------------

  // Resolve an AM artwork object. The URL template carries {w}x{h} size, an
  // optional literal SC.<CODE>. server-crop recipe, {c} crop style (read from
  // the artwork's own cropStyle, e.g. sr) and {f} extension. Substituting the
  // wrong crop (bb) makes mzstatic return a thin 150px banner instead of a
  // square; the SC recipe segment must be preserved, not stripped.
  function resolveArtwork(aw) {
    if (!aw) return undefined;
    var dict = aw.dictionary || aw;
    var url = dict && dict.url;
    if (!url) return undefined;
    var u = url.split('?')[0];
    var crop = aw.cropStyle || 'bb';
    if (/SC\.[A-Za-z0-9_]+/.test(u)) {
      u = u.replace(/\{w\}x\{h\}/, '600x600').replace(/\{f\}/g, 'jpg');
    } else {
      u = u.replace(/\{w\}x\{h\}/, '600x600').replace(/\{c\}/g, crop).replace(/\{f\}/g, 'jpg');
    }
    return u;
  }

  /** 1.6.1：只有纯数字才是目录艺人 id。资料库那套 r.xxx 在艺人页一律查不到，
   *  以前留着它，宿主就当「这个歌手有 id」去跳，结果点了没反应。 */
  function catalogArtistId(v) {
    var t = String(v || '').trim();
    return /^\d+$/.test(t) ? t : '';
  }

  function relArtists(item) {
    var rel = item.relationships && item.relationships.artists && item.relationships.artists.data;
    if (rel && rel.length) {
      return rel.map(function (a) {
        return { id: catalogArtistId(a.id), name: (a.attributes && a.attributes.name) || '' };
      });
    }
    var name = item.attributes && item.attributes.artistName;
    return name ? [{ id: '', name: name }] : [];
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

  async function resolveArtistIdByName(name) {
    var key = String(name || '').trim();
    if (!key) return '';
    artNameLoadSaved();
    if (artistIdByName[key]) return artistIdByName[key];
    try {
      var sf = await storefront();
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
      if (!hit && rows.length) {
        var firstNm = relayToSimplified((rows[0].attributes && rows[0].attributes.name) || '');
        var head = want.slice(0, 2);
        if (loose) hit = loose;
        else if (head && firstNm && firstNm.indexOf(head) >= 0) hit = String(rows[0].id);
      }
      if (hit) artistIdByName[key] = hit;
      // 3.4.2：查不到不再静默——「点了没反应」时日志里得能看出是名字没认出来
      else if (!artMissLogged[key]) {
        artMissLogged[key] = 1;
        try { coda.log.warn('AM 艺人：按名字「' + key + '」没在目录里找到（当前 ' + sf + '）'); } catch (eL2) { }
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
    var nowMemo = Date.now();
    if (!artMemoAt || nowMemo - artMemoAt > ARMEMO_TTL_MS) { artMemo = {}; artMemoAt = nowMemo; }
    var rest = [];
    for (var n0 = 0; n0 < need.length; n0++) {
      var known = artMemo[need[n0].cid];
      if (known && known.length && catalogArtistId(known[0] && known[0].id)) need[n0].song.artists = artKeepHan(need[n0].song.artists, known);
      else rest.push(need[n0]);
    }
    need = rest;
    if (!need.length) return true;
    var sf = await storefront();
    var byCid = {};
    for (var start = 0; start < need.length; start += 100) {
      var slice = need.slice(start, start + 100);
      var seenIds = {};
      var ids = [];
      for (var j = 0; j < slice.length; j++) {
        if (!seenIds[slice[j].cid]) { seenIds[slice[j].cid] = 1; ids.push(slice[j].cid); }
      }
      if (!ids.length) continue;
      try {
        var json = await api('/v1/catalog/' + sf + '/songs', {
          quiet: true,
          query: { ids: ids.join(','), include: 'artists' },
        });
        dataList(json).forEach(function (row) {
          var rel = row.relationships && row.relationships.artists && row.relationships.artists.data;
          if (!rel || !rel.length) return;
          byCid[String(row.id)] = rel.map(function (a) {
            return { id: String(a.id), name: (a.attributes && a.attributes.name) || '' };
          });
          artMemo[String(row.id)] = byCid[String(row.id)];
        });
      } catch (e) { /* 补不上不影响播放与歌词 */ }
    }
    artMemoSave();
    for (var k = 0; k < need.length; k++) {
      var fixed = byCid[need[k].cid];
      if (fixed && fixed.length && fixed[0].id) need[k].song.artists = artKeepHan(need[k].song.artists, fixed);
    }
    return true;
  }

  async function hydrateArtistIds(songs) {
    var list = songs || [];
    var need = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s) continue;
      var hasId = s.artists && s.artists.length && s.artists[0] && catalogArtistId(s.artists[0].id);
      if (hasId) continue;
      var cid = (s.data && s.data.catalogId) || '';
      if (!cid) {
        var raw = String(s.id || '');
        if (/^\d+$/.test(raw)) cid = raw;
      }
      if (cid) need.push({ song: s, cid: cid });
    }
    if (need.length) {
      try { await artistIdsByCid(need, list); } catch (eCid) { /* 补不上不影响下面按名字补 */ }
    }
    // 目录没补上的，按歌手名反查；一次最多 8 个名字，避免拖慢列表
    // 1.6.1：以前一次只补 8 个名字，长歌单里排在后面的歌手永远补不上，点了没反应。
    // 现在提到 16 个、每批 8 个并发；而且名字→id 有 30 天落盘，补过一次就再也不发请求。
    var names = [];
    for (var m = 0; m < list.length; m++) {
      var s2 = list[m];
      if (!s2) continue;
      var has2 = s2.artists && s2.artists.length && s2.artists[0] && catalogArtistId(s2.artists[0].id);
      if (has2) continue;
      var nm0 = s2.artists && s2.artists[0] && s2.artists[0].name;
      if (!nm0) continue;
      if (names.indexOf(nm0) < 0) names.push(nm0);
      if (names.length >= 16) break;
    }
    if (names.length) {
      for (var n = 0; n < names.length; n += 8) {
        var group = names.slice(n, n + 8);
        var found = await Promise.all(group.map(function (nm) { return resolveArtistIdByName(nm); }));
        for (var g = 0; g < group.length; g++) {
          var aid = found[g];
          if (!aid) continue;
          for (var p = 0; p < list.length; p++) {
            var s3 = list[p];
            if (!s3 || !s3.artists || !s3.artists.length) continue;
            if (s3.artists[0] && catalogArtistId(s3.artists[0].id)) continue;
            if (s3.artists[0] && s3.artists[0].name === group[g]) {
              s3.artists = [{ id: aid, name: group[g] }];
            }
          }
        }
      }
    }
    // 3.4.2：首屏只等 16 个名字，剩下的（长歌单里排在后面的歌手、上一轮被限流打断的）
    // 放到后台慢慢认。认到就先落进 30 天的名字缓存，再让宿主重取一次列表——
    // 表现上就是「刚点没反应，过几秒再点能跳了」，而不是永远点不动。
    var left = [];
    for (var q0 = 0; q0 < list.length; q0++) {
      var s4 = list[q0];
      if (!s4 || !s4.artists || !s4.artists.length) continue;
      if (s4.artists[0] && catalogArtistId(s4.artists[0].id)) continue;
      var nm4 = s4.artists[0] && s4.artists[0].name;
      if (nm4 && left.indexOf(nm4) < 0) left.push(nm4);
    }
    if (left.length) { try { artistBackfill(left); } catch (eBf) { } }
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
        try { coda.log.warn('AM 艺人：后台补上 ' + got + ' 个歌手 id'); } catch (eLg) { }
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

  // 资料库对象的 type 是 library-songs / library-albums，宿主的 kind 只认基础四类
  var KIND_MAP = {
    'library-songs': 'songs',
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
    var miss = [], seen = {};
    for (var i = 0; i < (list || []).length && miss.length < 40; i++) {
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
        query: { 'filter[isrc]': miss.join(','), limit: '50' },
      });
      var rows = dataList(j);
      for (var r = 0; r < rows.length; r++) {
        var at = rows[r].attributes || {};
        var is = realIsrc(at.isrc);
        var cat = String(rows[r].id || '');
        if (is && /^\d+$/.test(cat) && miss.indexOf(is) >= 0) {
          isrcCatLearn(is, sf, cat);
          try { zhLearn(is, cat, at.name, at.artistName); } catch (eZ) { }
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
          out.artists = [{ id: first.id || '', name: e.a }].concat(out.artists.slice(1));
        }
        // 2.4.22：专辑名一起换成国区写法（列表第二行是「艺人 - 专辑」）
        if (e.l && out.album && !zhHasHan(out.album.name || '')) out.album = { id: out.album.id, name: e.l };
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
    return zhLocalize({
      id: songId,
      title: a.name || '',
      artists: relArtists(item),
      album: relAlbum(item),
      durationMs: a.durationInMillis || undefined,
      isrc: sIsrc,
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
      try { coda.log.warn('AM 资料库：同一条歌单并掉 ' + dropped + ' 张（不同区服重复订阅）'); } catch (e) { }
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
        coda.log.warn('AM 资料库：卡名查询 ' + plid + '（' + sf + '）' +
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
        coda.log.warn('AM 资料库：卡名跟区服走「' + rows[i].title + '」→「' + nm + '」（' + sf +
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
        coda.log.warn('AM 资料库：专辑名锁国区 ' + id + '（' + sf + '）' +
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
          coda.log.warn('AM 资料库：专辑卡名「' + one.title + '」→「' + nm + '」（国区）');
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
      try { await libNameResolve(list); } catch (e) { }
    }
    zhStore();
    var hit = 0;
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r] || {};
      var a = row.attributes || row;
      var is2 = realIsrc(a.isrc || row.isrc || '');
      var k = zhKeyFor(is2, row.id);
      var e = k ? zhName[k] : null;
      if (!e || !e.n) continue;
      if (a.name !== e.n) { a.name = e.n; hit++; }
      if (e.a) {
        a.artistName = e.a;
        // 关系里的艺人（include=artists 带回来的那套）也要改名，否则 song() 会优先用英文
        var relA = row.relationships && row.relationships.artists && row.relationships.artists.data;
        if (relA && relA.length) {
          for (var ra = 0; ra < relA.length; ra++) {
            if (relA[ra] && relA[ra].attributes) relA[ra].attributes.name = e.a;
          }
        }
        row.artists = [{ id: ((row.artists && row.artists[0] && row.artists[0].id) ||
          (relA && relA[0] && relA[0].id) || ''), name: e.a }];
      }
      if (e.l) {
        a.albumName = e.l;
        var relAl = row.relationships && row.relationships.albums && row.relationships.albums.data;
        if (relAl && relAl[0] && relAl[0].attributes) relAl[0].attributes.name = e.l;
      }
    }
    if (hit) {
      try { coda.log.warn('AM 资料库：曲目锁国区 ' + hit + '/' + rows.length + ' 首改成国区写法'); } catch (eL) { }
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
    var learned = 0;
    // A. 国区 id 已知 → 按 ids 批量要名字
    for (var o = 0; o < ids.length; o += 40) {
      var chunk = ids.slice(o, o + 40);
      try {
        var j = await api('/v1/catalog/' + LIB_SF + '/songs', {
          quiet: true, timeout: 4000, query: { ids: chunk.join(',') },
        });
        var rr = dataList(j);
        for (var x = 0; x < rr.length; x++) {
          var a = rr[x].attributes || {};
          var cat = String(rr[x].id || '');
          var own = idOwner[cat];
          if (!own) continue;
          zhLearn(own, cat, a.name, a.artistName, a.albumName);
          learned++;
        }
      } catch (e) { }
    }
    // B. 国区 id 还不知道的 → 按 isrc 认（认的同时记名）
    if (byIsrc.length) {
      try { await isrcCatResolveBatch(byIsrc, LIB_SF); } catch (e2) { }
    }
    // 国区真没有这条（或国区名字本来就是英文）→ 记个负缓存，下次不再问
    zhStore();
    for (var n = 0; n < (list || []).length; n++) {
      var is3 = realIsrc(list[n]);
      if (!is3) continue;
      var k3 = zhKeyFor(is3, '');
      if (k3 && zhName[k3]) continue;
      zhName[k3] = { n: '', m: 1 };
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
      var nm = await plNameFetch(LIB_SF, id, { id: id, title: t, coverUrl: out.coverUrl });
      if (nm && nm !== t) {
        out.title = nm;
        try { coda.log.warn('AM 资料库：详情标题锁国区「' + t + '」→「' + nm + '」'); } catch (e) { }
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
          coda.log.warn('AM 歌单收藏：Apple 一直没收录 ' + cat + ' · 标记已清，可重新收藏');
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
          coda.log.warn('AM 歌单收藏：去重删掉重复条目 ' + list[i]);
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
          coda.log.warn('AM 歌单收藏：' + cat + ' 已被取消，后台确认停止');
          return;
        }
        var idx = await libraryPlaylistIndex(true);
        var got = libIdsForCat(idx, cat, title);
        if (got.length) {
          plPendingForget(cat);
          countDirty = true;
          plDedupe(cat, idx);
          coda.log.warn('AM 歌单收藏：' + cat + ' 已在资料库 ' + got[0] + ' · 原版已跟上');
          return;
        }
      }
      if (!plPendingFresh(cat) && !plLikedFresh(cat)) {
        coda.log.warn('AM 歌单收藏：' + cat + ' 已被取消，不再补写资料库');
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
          coda.log.warn('AM 歌单收藏：' + cat + ' 补写资料库写法#' + (f + 1) + ' 被拒 ' + wErr);
        }
      }
      coda.log.warn('AM 歌单收藏：' + cat + ' favorites 没落地 · 补写资料库 ' + (wrote ? '已提交' : ('失败 ' + wErr)));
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
          coda.log.warn('AM 歌单收藏：' + cat + ' 已加入资料库 ' + got2[0] + ' · 补写确认');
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
          coda.log.warn('AM 歌单收藏：' + cat + ' 撤掉 favorites 再打一次，等 Apple 重建条目');
          for (var k2 = 0; k2 < 4; k2++) {
            await sleepMs(900);
            var idx3 = await libraryPlaylistIndex(true);
            var got3 = libIdsForCat(idx3, cat, title);
            if (got3.length) {
              plPendingForget(cat);
              countDirty = true;
              plDedupe(cat, idx3);
              coda.log.warn('AM 歌单收藏：' + cat + ' 已加入资料库 ' + got3[0] + ' · 重打 favorites 确认');
              return;
            }
          }
        } catch (e) { coda.log.warn('AM 歌单收藏：' + cat + ' 重打 favorites 失败 ' + ((e && e.message) || '')); }
      }
      // 真的没落地：把乐观标记撤掉，别让星一直亮着骗人，下次点收藏会从头再走一遍
      plPendingForget(cat);
      plLikedForget(cat);
      countDirty = true;
      coda.log.warn('AM 歌单收藏：' + cat + '「' + title + '」补写后仍未落库 · 标记已撤，可再点一次收藏重试');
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

  function artist(item) {
    var a = item.attributes || {};
    var out = {
      id: String(item.id),
      name: a.name || '',
      coverUrl: resolveArtwork(a.artwork),
      data: { kind: kindOf(item) },
    };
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
    if (recCache && recCache.sf === sfKey && Date.now() - recCache.at < REC_TTL_MS) return recCache.items;
    if (!(await recsMatchRegion())) {
      try {
        coda.log.warn('AM 推荐：账号区与内容区（' + String(REGION_OVERRIDE) + '）不一致，跳过账号推荐，改由本区榜单补位');
      } catch (eRg) { }
      recCache = { at: Date.now(), sf: sfKey, items: [] };
      return [];
    }
    if (recPending) return recPending;   // 并发调用共用同一次请求
    recPending = fetchRecommendationItems();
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
      coda.log.warn('AM recommendations failed:', e && e.code, e && e.message);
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
      coda.log.warn('AM recommendations: empty groups response');
    } else if (!out.length) {
      coda.log.warn('AM recommendations:', rows.length, 'groups but 0 items');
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
      coda.log.warn('AM 推荐兜底：榜单歌单失败 ' + chartErr);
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
      try { coda.log.warn('AM 推荐兜底：索引 ' + tUsed + 'ms · 榜单 ' + tChart + 'ms · 场景词 ' + tKw + 'ms · 总计 ' + (Date.now() - tAll) + 'ms'); } catch (e9) { }
      coda.log.warn('AM 推荐兜底：用「' + sf + '」出 ' + out.length + ' 张（榜单 ' + chartN + ' · 场景词 ' + kwN +
        ' · 榜单候选 ' + candN + ' 张里 ' + hitN + ' 张与下方货架重样，货架共 ' +
        (Object.keys(used.ids || {}).length + Object.keys(used.titles || {}).length) + ' 条索引）');
    } else {
      coda.log.warn(chartErr
        ? 'AM 推荐兜底：榜单取不到（' + chartErr + '），推荐位本次为空'
        : 'AM 推荐兜底：本区没有可用的独立歌单（下方货架已占满）');
    }
    return out;
  }

  async function fetchRecommendationItems() {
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
        coda.log.warn('AM cn account rec failed:', ea && ea.code, ea && ea.message);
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
        coda.log.warn('AM cn editorial failed:', e0 && e0.code, e0 && e0.message);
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
        coda.log.warn('AM cn charts failed:', e && e.code, e && e.message);
      }
      if (picks.length) {
        recCache = { at: Date.now(), sf: String(sfNowSync() || ''), items: picks };
        return picks;
      }
      coda.log.warn('AM cn: no picks at all, falling back to account recommendations');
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
    recCache = { at: Date.now(), sf: String(sfNowSync() || ''), items: out };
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
  function cachePreview(id, rows) {
    previewCache[id] = { at: Date.now(), rows: rows };
    return rows;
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
      try { coda.log.warn('AM 货架：先用上次落盘的 ' + stale.length + ' 条，后台换新'); } catch (e) { }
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
    var json = await api('/v1/catalog/' + sf + '/charts', {
      query: { types: 'playlists,songs,albums', limit: '20' },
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
      try { coda.log.warn('AM 货架：按曲风追加 ' + out.length + '/' + picked.length + ' 条歌单货架（' + sf + '）'); } catch (e) { }
    } else {
      try { coda.log.warn('AM 货架：曲风歌单一条也没取到（' + picked.length + ' 个曲风都空）'); } catch (e) { }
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
        quiet: true, timeout: 5000, back: true,     // 3.0.0：后台车道，别挡住用户正在等的搜索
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
        try { coda.log.warn('AM 货架：关键词搜索用时 ' + (Date.now() - started) + 'ms'); } catch (e0) { }
        try { coda.log.warn('AM 货架：按关键词追加 ' + out.length + '/' + PLAYLIST_KEYWORDS.length + ' 条歌单货架（' + sf + '）'); } catch (e) { }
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
      kwSearchAll(sf).then(function (rows) {
        if (rows && rows.length && pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e) { } }
      }).catch(function () { });
      return kwSecsCache.sections;
    }
    return await kwSearchAll(sf);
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
    try { coda.log.warn('AM 货架：关键词货架后台补 ' + added + ' 行（探索页自动刷新）'); } catch (e) { }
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
            try { coda.log.warn('AM 货架：换区货架 ' + allSecs.length + ' 条，用时 ' + (Date.now() - t0) + 'ms'); } catch (e9) { }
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
            try { coda.log.warn('AM 货架：换区货架 ' + regFirst.length + ' 条，用时 ' + (Date.now() - t0) + 'ms（榜单先出，关键词后台补）'); } catch (e9) { }
            return regFirst;
          }
          // 榜单也空 → 只能等关键词
          var kwOnly = await kwTask;
          var fallbackSecs = kwOnly.length ? kwOnly : await genrePlaylistSections().catch(function () { return []; });
          if (fallbackSecs.length) {
            browseCommit(fallbackSecs, sf, ep0);
            try { coda.log.warn('AM 货架：换区货架 ' + fallbackSecs.length + ' 条，用时 ' + (Date.now() - t0) + 'ms（仅关键词）'); } catch (e9) { }
            return fallbackSecs;
          }
        }
      } catch (e) {
        coda.log.warn('AM 换区货架失败，回退网页 browse：' + (e && e.message));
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
        coda.log.warn('AM browse parse failed:', e && e.message);
      }
    }
    // 1.3.8：网页没解析出来（下架、改版、被墙）时，至少把内容区榜单货架顶上，别让探索页空着
    if (!sections.length) {
      try {
        var fb = await regionChartSections();
        if (fb.length) {
          sections = fb;
          try { coda.log.warn('AM 货架：网页没解析出来，用内容区榜单兜底（' + fb.length + ' 条）'); } catch (e0) { }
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
    return {
      id: String(id),
      title: item.title || '',
      artists: artist ? [{ id: '', name: artist }] : [],
      album: undefined,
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
      artists: artist ? [{ id: '', name: artist }] : [],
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
    catch (e) { coda.log.warn('AM 本地收藏：写入失败 ' + ((e && e.message) || '')); return false; }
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
    coda.log.warn(what, detail);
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
  var RELAY_REPROBE_MS = 6 * 1000;
  var RELAY_MISS_MS = 5 * 60 * 1000;     // 没搜到只记 5 分钟，别把偶然的失败锁死
  // 1.3.9 提速：宿主明明给了 30 秒，我们也别真用满。搜索整段压 4.2 秒、取流压 4 秒，
  // 拿不到就交回宿主换源——干等 12 秒比「没有」更让人以为卡死。
  var RELAY_SEARCH_BUDGET_MS = 4200;
  var RELAY_STREAM_BUDGET_MS = 4000;
  function relaySleep(ms) {
    return new Promise(function (r) { try { setTimeout(r, ms); } catch (e) { r(); } });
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
  var relayDeadStatus = 0;   // 3.4.4：最近一次验链被判死时的 HTTP 状态（0 = 没连上）
  var relayAskAt = {};       // 3.4.4：曲目|档位 → 上次被要地址的时间（宿主重试/切档的判据）
  var relayAskCount = 0;
  var altDemote = '';        // 3.4.4：这一轮排到最后的通道（上一条地址就是它给的，且已经死了）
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
      location: relayHeader(resp, 'location'),
      length: relayHeader(resp, 'content-length'),
      // 3.4.7：分段请求要拿"整条多长"（content-range: bytes 0-1023/6713375），
      // 光有 content-length 只是这一段的 1024，反算不出码率。
      range: relayHeader(resp, 'content-range'),
    };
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
    var n = Number(value);
    if (!n || n < 0) return 0;
    return n < 10000 ? Math.round(n * 1000) : Math.round(n);   // 咪咕给秒，网易云给毫秒
  }

  /** 候选打分：标题键相等是门票，艺人必须对上；版本不一致只在原版取不到流时降级用 */
  /** 候选的专辑键：provider 层有的直接给了 albumKey，只给字符串的这里现算 */
  /** 翻唱/翻弹/改编这类「不是本人那条录音」的标题标记（跨语言也认日文写法） */
  function relayCoverMark(text) {
    var s0 = relayToSimplified(relayWiden(text));
    return /(翻自|翻唱|翻弹|翻录|cover|cos\s*[:：]|原唱|致敬|tribute|模仿|女声版|男声版|童声|合唱|ソロ|solo\s*ver|钢琴版|吉他版|八音盒|music\s*box)/i.test(s0);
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
    // 3.8.1：YouTube Music 只有 128k AAC，任何一档真无损/320k 都比它强。
    // 排名按分数走，光靠 provRank 只在同分时才起作用，所以这里直接压一档：
    // 让它永远排在「同样对得上」的网易/QQ/酷我/酷狗/咪咕后面，只补真空。
    if (cand.provider === 'ytm') s0 -= 25;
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
  function relayFuzzySet(on) {
    var before = relayFuzzyOn();
    relayFuzzyCache = !!on;
    try { coda.storage.set(RELAY_FUZZY_KEY + String(SESSION_SLOT || 'am-session'), on ? '1' : '0'); } catch (e) { }
    if (before !== !!on) {
      try { relayCache = {}; relayCacheCount = 0; relayHiCache = {}; relayRankCache = {}; relayPicked = {}; relayPickedCount = 0; } catch (e2) { }
    }
  }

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

  var COVER_BAN_RE = /伴奏|纯音乐|消音|karaoke|instrumental|off\s*vocal|钢琴版|吉他版|八音盒|music\s*box|翻奏|纯钢琴|piano\s*(cover|version)|混音|remix|dj版|串烧|medley|megamix|mashup|片段|试听|加速|降速|变速|倍速|sped\s*up|slowed|nightcore|\b8d\b|tv\s*(size|ver)|小样|翻唱|\bcover\b|ai\s*(翻|cover|翻调)|改编|轻音乐|音乐团|器乐|演奏|口琴|萨克斯|双排键|手风琴|交响|弦乐|古筝|二胡|琵琶|尤克里里|新歌声|好声音|我是歌手|歌手\s*20|蒙面唱将|我们的歌|天赐的声音|跨界歌王|声生不息|披荆斩棘|乘风破浪|中国新说唱|明日之子|春晚|跨年|金曲奖/i;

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

  function qqCookieFromSession(res) {
    var list = (res && res.cookies) || [];
    if (!list.length) {
      try { list = coda.net.cookies.list('y.qq.com') || []; } catch (e) { list = []; }
    }
    var seen = {}, parts = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i] || {};
      var n = String(c.name || '');
      if (!n || seen[n] || !QQ_COOKIE_KEEP.test(n)) continue;
      var v = String(c.value == null ? '' : c.value);
      if (!v) continue;
      seen[n] = 1;
      parts.push(n + '=' + v);
    }
    return parts.join('; ');
  }

  /** 落盘成功返回 '' ，失败返回原因（日志里要能看出卡在哪一步） */
  function qqSaveCookie(header) {
    var ck = String(header || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!ck) return '页面没有留下 Cookie';
    if (!/(?:^|;\s*)(?:uin|p_uin)=o?\d+/.test(ck)) return '没拿到 uin';
    if (!/(?:^|;\s*)(?:qqmusic_key|qm_keyst)=[^;]{6,}/.test(ck)) return '没拿到播放密钥（扫码后要点「确认登录」）';
    try { coda.secrets.set(QQ_SLOT, ck); } catch (e) { return '钥匙串写入失败'; }
    qqCookieCache = null;
    return '';
  }

  function qqClearLogin() {
    try { coda.secrets.set(QQ_SLOT, null); } catch (e) { }
    qqCookieCache = null;
    try { relayCache = {}; relayCacheCount = 0; relayHiCache = {}; relayRankCache = {}; relayPicked = {}; relayPickedCount = 0; } catch (e2) { }
  }

  /** 登录后自检一次取流：能拿到直链说明这条源真的起作用了，拿不到也把原因说清 */
  async function qqProbe() {
    var tries = ['晴天 周杰伦', '起风了 买辣椒也用券'];
    for (var i = 0; i < tries.length; i++) {
      try {
        var rows = await qqSearch(tries[i], 8000);
        if (!rows || !rows.length) continue;
        var st = await qqStream(rows[0], 8000);
        if (st && st.url) return { ok: true, title: rows[0].title };
        return { ok: false, why: '这首是付费/会员曲，换免费曲才看得出' };
      } catch (e) { }
    }
    return { ok: false, why: '接口暂时没回' };
  }

  // ---- 2.4.14：QQ 登录走 QQ 互联的扫码页 --------------------------------
  // 以前直接把 https://y.qq.com/ 塞进网页会话，那是手机版首页：推荐/排行/歌单
  // 一应俱全，就是没有登录入口（用户截图里翻遍都找不到），所以永远扫不到码。
  // 现在开的是 QQ 互联的授权页（display=pc），出来的就是标准扫码页；扫完确认后
  // 跳回 y.qq.com/portal/wx_redirect.html，地址里带 code，再拿 code 换 QQ 音乐票据。
  // 同一套流程 Coda 自己的 QQ 音乐插件在用，客户端认的就是这一套。
  var QQ_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  var QQ_WEB_REDIRECT = 'https://y.qq.com/portal/wx_redirect.html';

  function qqLoginUrl(state) {
    return 'https://graph.qq.com/oauth2.0/authorize?response_type=code&client_id=100497308' +
      '&scope=all&state=' + encodeURIComponent(state) + '&display=pc' +
      '&redirect_uri=' + encodeURIComponent(QQ_WEB_REDIRECT + '?login_type=1&surl=https://y.qq.com/');
  }

  /** 从登录页返回的地址里取 code（整串都扫一遍：code 可能在 query 也可能在 # 后面） */
  function qqCodeFromUrl(raw) {
    var m = /[?&#]code=([^&#]+)/.exec(String(raw || ''));
    if (!m) return '';
    var code = '';
    try { code = decodeURIComponent(m[1]); } catch (e) { code = m[1]; }
    return code || '';
  }

  /** code → QQ 音乐票据：u.y.qq.com 的 QQConnectLogin.LoginServer / QQLogin */
  async function qqExchangeCode(code) {
    var res = await coda.net.fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': QQ_DESKTOP_UA, Referer: 'https://y.qq.com/' },
      json: {
        comm: { g_tk: 5381, platform: 'yqq', ct: 24, cv: 0 },
        req: { module: 'QQConnectLogin.LoginServer', method: 'QQLogin', param: { code: String(code) } },
      },
      timeout: 15000,
    });
    if (!res || !res.ok) throw new Error('票据接口 HTTP ' + ((res && res.status) || 'err'));
    var text = await res.text();
    var json = null;
    try { json = JSON.parse(text); } catch (eP) { json = null; }
    if (!json) throw new Error('票据接口没返回 JSON');
    if (typeof json.code === 'number' && json.code !== 0) throw new Error('票据接口 code ' + json.code);
    var req = json.req || {};
    if (typeof req.code === 'number' && req.code !== 0) throw new Error('票据换取失败 ' + req.code);
    var d = req.data || {};
    var key = String(d.musickey || '').trim();
    if (!key) throw new Error('票据里没有 musickey');
    var uin = String(d.str_musicid || d.musicid || '').trim();
    var parts = [];
    if (uin && uin !== '0') parts.push('uin=' + uin);
    parts.push('qqmusic_key=' + key);
    parts.push('qm_keyst=' + key);
    parts.push('music_key=' + key);
    if (d.encryptUin) parts.push('encryptUin=' + String(d.encryptUin));
    if (typeof d.loginType === 'number') parts.push('music_login_type=' + String(d.loginType));
    for (var i = 0; i < ['openid', 'refresh_token', 'refresh_key', 'musickeyCreateTime', 'keyExpiresIn'].length; i++) {
      var k = ['openid', 'refresh_token', 'refresh_key', 'musickeyCreateTime', 'keyExpiresIn'][i];
      if (d[k]) parts.push(k + '=' + String(d[k]));
    }
    return parts.join('; ');
  }

  function qqSleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  /** 扫码页一直开着，谁先到算谁：页面地址带 code / 页面落了 qqmusic_key 的 Cookie */
  /** iOS 上 openPage 是后台页，用户看不到二维码；那边只能用宿主自带网页会话（弹窗式） */
  function qqVisiblePageOk() {
    try {
      var d = (coda && coda.device) || {};
      var p = String(d.platform || d.os || d.system || '').toLowerCase();
      if (/ios|iphone|ipad|ipados/.test(p)) return false;
    } catch (e) { }
    return true;
  }

  async function qqScanSession() {
    if (!qqVisiblePageOk()) {
      coda.log.warn('QQ：iPhone 上用宿主网页会话扫码（openPage 在 iOS 是后台页，看不见二维码）');
      return null;
    }
    var state = String(Date.now()) + Math.floor(Math.random() * 1e6);
    var page = null;
    try {
      page = await coda.ui.openPage({ url: qqLoginUrl(state), userAgent: QQ_DESKTOP_UA });
    } catch (eP) {
      coda.log.warn('QQ：openPage 不可用，改用网页会话 —— ' + String((eP && eP.message) || eP));
      page = null;
    }
    if (!page) return null;
    try { await page.show({ title: 'QQ 音乐登录（扫码后自动完成）' }); } catch (eS) { }
    coda.log.warn('QQ：扫码页已打开，等你扫码确认（最多等 5 分钟）');
    var deadline = Date.now() + 300000;
    var tick = 0;
    var header = '';
    var lastHref = '';
    while (Date.now() < deadline) {
      await qqSleep(1500);
      tick++;
      var list = null;
      try { list = await page.cookies(); } catch (eC) { list = null; }
      if (!list) break;                                   // 用户把页面关了
      var ck = qqCookieFromSession({ cookies: list });
      if (ck && /(?:qqmusic_key|qm_keyst)=[^;]{6,}/.test(ck)) { header = ck; break; }
      if (tick % 2 === 0) {
        var href = '';
        try { href = String(await page.evaluate('location.href') || ''); } catch (eH) { href = ''; }
        if (href && href !== lastHref) {
          lastHref = href;
          coda.log.warn('QQ：扫码页转到 ' + href.slice(0, 90));
        }
        var code = qqCodeFromUrl(href);
        if (code) {
          try {
            header = await qqExchangeCode(code);
            break;
          } catch (eX) {
            coda.log.warn('QQ：code 换票据失败 —— ' + String((eX && eX.message) || eX));
          }
        }
      }
    }
    try { await page.close(); } catch (eCl) { }
    if (!header) return null;
    var bad0 = qqSaveCookie(header);
    if (bad0) { coda.log.warn('QQ：扫码后没取到登录态 —— ' + bad0); return null; }
    return header;
  }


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
      coda.log.warn('QQ：已停用（内置源不需要 QQ 登录）' + (isOut ? '，本地票据已清' : ''));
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
          coda.log.info('relay: 网易只给试听（' + (secs || (trial && trial.end)) + 's），换下一个候选');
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
          var hp = await relayFetch(mu, { method: 'HEAD', timeout: Math.min(Number(timeoutMs) || 4000, 1600) });
          mlen = Number(hp.length) || 0;
        } catch (eMp) { mlen = 0; }
      }
      var msec = (mlen > 0 && Number(cand.ms) > 0) ? mlen * 8 / 128000 : 0;
      if (msec > 0 && msec < (Number(cand.ms) / 1000) * 0.6) {
        try {
          coda.log.info('relay: 咪咕只给 ' + Math.round(msec) + 's（曲目 ' + Math.round(Number(cand.ms) / 1000) + 's），当广告/片段跳过');
        } catch (eMg) { }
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
        var kh = await relayFetch(url, { method: 'HEAD', timeout: Math.min(Number(timeoutMs) || 8000, 1600) });
        len = Number(kh.length) || 0;
      } catch (eKh) { len = 0; }
    }
    if (len > 0 && Number(cand.ms) > 0) {
      var ksec = len * 8 / 128000;
      if (ksec < (Number(cand.ms) / 1000) * 0.6) {
        try {
          coda.log.info('relay: 酷我只给 ' + Math.round(ksec) + 's（曲目 ' + Math.round(Number(cand.ms) / 1000) + 's），当广告/片段跳过');
        } catch (eKg) { }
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
      ms: relayMs((item && item.durationMs) || 0),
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
      : p === 'kg' ? '酷狗' : p === 'ytm' ? 'YouTube Music' : '咪咕';
  }

  /** 「有候选但拿不到播放地址」的按源计数，用来把失败原因说清楚 */
  var relayMissBy = {};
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
    // 3.10.0：YouTube 没给地址时把那句真话带出来，别再让人猜是版权还是被风控
    var tail = '均为版权独占或仅试听';
    if (relayMissBy['YouTube Music'] && ytmLastWhy) tail += '（YouTube ' + ytmLastWhy + '）';
    return parts.join('、') + tail;
  }

  /** 候选 0 时：每个源这次进了几条池 */
  function relayPoolNote() {
    var names = [['netease', '网易'], ['qq', 'QQ'], ['kuwo', '酷我'], ['migu', '咪咕'], ['kg', '酷狗'], ['ytm', 'YouTube']];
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

  // ---- YouTube Music 内置源（3.7.9）---------------------------------------
  // 只走两家公开接口：WEB_REMIX 搜歌、ANDROID_VR 取音频直链。
  // 不做签名解密（不啃 player.js 的 nsig）、不登录、不用 Cookie：
  //   · 搜索回来的行是干净的「歌名 + 艺人 + 时长」，正好能过 relayScore 那套凭证；
  //   · ANDROID_VR 的播放响应自带可直接播的签名直链，最高 128k AAC
  //     （YouTube 侧本来就没有无损），所以这一源永远排在真无损源后面；
  //   · 只认 audio/mp4（AAC）：WebM/Opus 在 iOS 播放器里放不出来，拿了也白搭。
  var YTM_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
  var YTM_API = 'https://youtubei.googleapis.com/youtubei/v1/';
  var YTM_UA = 'com.android.youtube/';
  var YTM_VR_UA = 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12; en_US; Quest 3) gzip';
  var YTM_SEARCH_VER = '1.20241201.01.00';

  // 3.8.8：YouTube Music 的 WEB_REMIX 搜索对未登录请求已经只剩「歌手/资料卡」，
  // 而**普通 YouTube**（www.youtube.com 的 WEB 客户端）同一个 key、同样不登录，
  // 照样一次回 20 条 videoRenderer（带 videoId / 标题 / 上传者 / 时长）。
  // 所以搜索改走这条普通通道：拿到的候选带 owner 与 lengthText，时长能进时长门。
  var YTM_WEB_API = 'https://www.youtube.com/youtubei/v1/';
  var YTM_WEB_VER = '2.20241201.00.00';
  var YTM_WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  // 3.8.8：播放侧的死结是 YouTube 的「请登录，以便我们确认你不是聊天机器人」，
  // 这是按出口 IP 风控的，插件绕不过去；但带一份**已登录的曲奇**就过。
  // 不再让你记命令：直接读宿主浏览器里现成的 youtube.com 曲奇（在 Coda 里登过
  // YouTube 就有），没有就当没这回事——全自动，出错也不打扰你。
  var YTM_COOKIE_KEEP = /^(SID|HSID|SSID|APISID|SAPISID|__Secure-1PAPISID|__Secure-3PAPISID|__Secure-1PSID|__Secure-3PSID|__Secure-1PSIDTS|__Secure-3PSIDTS|LOGIN_INFO|VISITOR_INFO1_LIVE|PREF|YSC|SIDCC|__Secure-1PSIDCC|__Secure-3PSIDCC)$/;
  var ytmCookieCache = null, ytmCookieAt = 0;
  // 3.10.0：登录态存插件自己的钥匙串（YouTube 登录 走宿主网页，取到的曲奇写这里）。
  // 这条比「借宿主曲奇」可靠：宿主网页的曲奇未必落进 coda.net.cookies 这口缸。
  var YT_SLOT = 'yt-cookies';
  function ytmCookie() {
    if (ytmCookieCache !== null && (Date.now() - ytmCookieAt) < 3 * 60 * 1000) return ytmCookieCache;
    var out = [];
    var st = '';
    try { st = coda.secrets.get(YT_SLOT) || ''; } catch (eS) { st = ''; }
    if (st) {
      var rows = String(st).split(';');
      for (var r0 = 0; r0 < rows.length; r0++) {
        var kv0 = String(rows[r0] || '').trim();
        if (!kv0) continue;
        var nm = kv0.split('=')[0];
        if (!YTM_COOKIE_KEEP.test(nm)) continue;
        if (out.indexOf(kv0) < 0) out.push(kv0);
      }
    }
    var domains = ['youtube.com', '.youtube.com', 'music.youtube.com', 'www.youtube.com'];
    for (var d = 0; d < domains.length; d++) {
      var list = [];
      try { list = coda.net.cookies.list(domains[d]) || []; } catch (e) { list = []; }
      for (var i = 0; i < list.length; i++) {
        var c = list[i] || {};
        if (!c.name || c.value == null) continue;
        if (!YTM_COOKIE_KEEP.test(String(c.name))) continue;
        var kv = String(c.name) + '=' + String(c.value);
        if (out.indexOf(kv) < 0) out.push(kv);
      }
    }
    ytmCookieCache = out.join('; ');
    ytmCookieAt = Date.now();
    return ytmCookieCache;
  }
  // 最近一次被 YouTube 要求人机验证的时刻（自检/日志里说人话用）
  var ytmGateAt = 0;

  // 游客身份（visitorData）：搜索响应里会带一条，把它回填进播放请求能显著降低
  // 「Sign in to confirm you're not a bot」的概率——不登录也拿得到这份 cookie 级凭证。
  var ytmVisitor = '';

  // 3.8.4：YouTube Music 这条通道现在对未登录请求只回「歌手/专辑卡」，搜不到可播的曲目，
  // 而它排在池子最后、预算 4.2 秒——每首歌都白等一次。连续空手几次就先歇 10 分钟。
  var ytmZeroStreak = 0;
  var ytmZeroUntil = 0;

  async function ytmPost(path, payload, timeoutMs, ua, host) {
    // 3.8.8：host 可切。music.youtube.com 的域名对 WEB 客户端不认，
    // 普通搜索必须打 www.youtube.com；带曲奇时两边都要回放 Cookie。
    var base = host || YTM_API;
    var isWeb = base.indexOf('www.youtube.com') >= 0;
    var origin = isWeb ? 'https://www.youtube.com' : 'https://music.youtube.com';
    var headers = {
      'Content-Type': 'application/json',
      'User-Agent': ua || YTM_UA,
      'Origin': origin,
      'Referer': origin + '/',
    };
    // 普通网页客户端要求这两条和 context.client 对上，否则回 400
    if (isWeb) {
      headers['X-YouTube-Client-Name'] = '1';
      headers['X-YouTube-Client-Version'] = YTM_WEB_VER;
    }
    var ck = ytmCookie();
    if (ck) headers['Cookie'] = ck;
    var r = await relayFetch(base + path + '?prettyPrint=false&key=' + YTM_KEY, {
      method: 'POST',
      timeout: timeoutMs || 4000,
      headers: headers,
      body: JSON.stringify(payload || {}),
    });
    try {
      var vd = r && r.json && r.json.responseContext && r.json.responseContext.visitorData;
      if (vd && typeof vd === 'string') ytmVisitor = vd;
    } catch (eV) { }
    return r;
  }

  /** 递归找 musicResponsiveListItemRenderer（搜索结果是多层 section 套下来的） */
  function ytmWalk(node, fn, depth) {
    if (!node || typeof node !== 'object' || depth > 14) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) ytmWalk(node[i], fn, depth + 1);
      return;
    }
    fn(node);
    for (var k in node) {
      if (!Object.prototype.hasOwnProperty.call(node, k)) continue;
      ytmWalk(node[k], fn, depth + 1);
    }
  }

  /** 一列里的文字（flexColumn 的 runs，或 fixedColumn 的 simpleText） */
  function ytmColText(col) {
    var fr = col && (col.musicResponsiveListItemFlexColumnRenderer || col.musicResponsiveListItemFixedColumnRenderer);
    var tx = fr && fr.text;
    var out = [];
    if (!tx) return out;
    if (tx.simpleText) { out.push(String(tx.simpleText)); return out; }
    var runs = tx.runs || [];
    for (var i = 0; i < runs.length; i++) {
      if (runs[i] && runs[i].text) out.push(String(runs[i].text));
    }
    return out;
  }

  /** 3.8.1：把一列切成「段 + 段内艺人」。
   *  YouTube 的副标题是 runs 拼的：「歌曲」「 • 」「羅大佑」「和」「蔣志光」。
   *  旧代码把 runs 直接粘成一串（羅大佑和蔣志光），再按 ,、/& 拆——「和」拆不开，
   *  整串就成了一个艺人名，relayArtistHit 一对不上，整条候选被判死。
   *  真机日志里 YouTube Music 一条都进不了池，就是这一处。 */
  var YTM_JOIN_WORD_RE = /^(?:和|與|与|及|＆|&|\+|×|✕|x|X|feat\.?|ft\.?|featuring|with)$/i;
  function ytmColPieces(col) {
    var fr = col && (col.musicResponsiveListItemFlexColumnRenderer || col.musicResponsiveListItemFixedColumnRenderer);
    var tx = fr && fr.text;
    var out = [];
    if (!tx) return out;
    if (tx.simpleText) { out.push({ text: String(tx.simpleText), names: [] }); return out; }
    var runs = tx.runs || [];
    var names = [], cur = '';
    function flushName() {
      var s = String(cur || '').trim();
      cur = '';
      if (s) names.push(s);
    }
    function flushSeg() {
      flushName();
      if (names.length) out.push({ text: names.join(' '), names: names.slice() });
      names = [];
    }
    for (var i = 0; i < runs.length; i++) {
      var t = String((runs[i] && runs[i].text) || '');
      if (!t) continue;
      // 段分隔（" • "）：这一段到此为止，下一条艺人重新起头
      if (/^[\s•·]*[•·][\s•·]*$/.test(t)) { flushSeg(); continue; }
      var tc = t.trim();
      if (tc && YTM_JOIN_WORD_RE.test(tc)) { flushName(); continue; }
      cur += t;
    }
    flushSeg();
    return out;
  }

  /** "6:30" / "1:02:03" → 毫秒 */
  function ytmClockMs(text) {
    var m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
    if (!m) return 0;
    var h = Number(m[1] || 0), mi = Number(m[2] || 0), se = Number(m[3] || 0);
    return ((h * 60 + mi) * 60 + se) * 1000;
  }

  /** 纯文本（simpleText 或 runs 拼接） */
  function ytmText(t) {
    if (!t) return '';
    if (t.simpleText != null) return String(t.simpleText);
    if (t.runs) {
      var s = '';
      for (var i = 0; i < t.runs.length; i++) s += String((t.runs[i] && t.runs[i].text) || '');
      return s;
    }
    return '';
  }

  /** 「羅大佑 蔣志光 - 皇后大道東 MV」→ 左半是署名，右半是歌名。
   *  UGC 投稿的署名不写在结构化字段里，只藏在标题的这个连字符里，不拆就认不出艺人。 */
  function ytmSplitDash(title) {
    var s = String(title || '');
    var m = /^(.{1,40}?)\s+[-–—]\s+(.+)$/.exec(s);
    if (!m) return null;
    var left = String(m[1] || '').trim(), right = String(m[2] || '').trim();
    if (!left || !right) return null;
    if (/[《「【(（]/.test(left)) return null;      // 左边是书名号里的东西，不像署名
    return { by: left, song: right };
  }

  // 投稿标题里那些不是歌名的尾巴：MV、官方、高清、音频修复版……留着会让歌名键多一截，
  // 「皇后大道東 MV」和「皇后大道东」就永远只是 loose，原版也过不了 exact 那道门。
  var YTM_NOISE_RE = /^(mv|m\/v|official|officialmv|hd|hq|4k|8k|audio|lyric|lyrics|lyricvideo|官方|官方mv|高清|高畫質|完整版|修復版|修复版|音頻|音频|無損|无损|中文字幕|字幕|歌詞|歌词|歌詞版|歌词版|live|現場|现场|版)$/i;
  function ytmCleanSong(s) {
    var t = String(s || '').replace(/[（(\[【][^）)\]】]*[）)\]】]/g, ' ');
    var toks = t.split(/\s+/), out = [];
    for (var i = 0; i < toks.length; i++) {
      var w = toks[i];
      if (!w) continue;
      if (YTM_NOISE_RE.test(w)) continue;
      out.push(w);
    }
    var r = out.join(' ').trim();
    return r || String(s || '').trim();
  }

  /** 普通 YouTube 搜索结果 → 候选（videoRenderer 结构） */
  function ytmParseWeb(json) {
    var out = [];
    var seen = {};
    ytmWalk(json, function (n) {
      var v = n && n.videoRenderer;
      if (!v) return;
      var id = String(v.videoId || '');
      if (!id || seen[id]) return;
      var title = ytmText(v.title).trim();
      if (!title) return;
      seen[id] = 1;
      var owner = (ytmText(v.ownerText) || ytmText(v.longBylineText)).trim();
      var ms = ytmClockMs(ytmText(v.lengthText));
      var dash = ytmSplitDash(title);
      var artists = [];
      if (dash) {
        // 署名常写成「羅大佑 蔣志光」——中间是空格，不按空格切就会变成一个六字艺人名，
        // 3.8.1 那个「和」字拆不开的坑换了个字再来一次（3.8.8 修）。
        artists = dash.by.split(/[\s、,，\/&＆]+|和|與|与|\bfeat\.?\b|\bft\.?\b/i)
          .map(function (a) { return String(a || '').trim(); })
          .filter(function (a) { return !!a; });
      }
      var alts = [];
      var pushAlt = function (s) {
        var x = String(s || '').trim();
        if (x && alts.indexOf(x) < 0 && x !== title) alts.push(x);
      };
      if (dash && dash.song) { pushAlt(dash.song); pushAlt(ytmCleanSong(dash.song)); }
      pushAlt(ytmCleanSong(title));
      out.push({
        provider: 'ytm',
        id: id,
        title: title,
        artists: artists,
        altTitles: alts,
        album: '',
        ms: ms,
        ytmType: 'VIDEO',
        owner: owner,          // 上传者：只用于日志，不参与署名匹配
      });
    });
    return out;
  }

  /** 3.8.8 新的搜索主路：普通 YouTube 的 WEB 客户端（不登录也能回 20 条） */
  async function ytmSearchWeb(q, budget) {
    var body = {
      context: { client: { clientName: 'WEB', clientVersion: YTM_WEB_VER, hl: 'zh-CN', gl: 'HK' } },
      query: q,
    };
    var r = await ytmPost('search', body, budget, YTM_WEB_UA, YTM_WEB_API);
    if (!r || !r.ok || !r.json) {
      try {
        coda.log.warn('relay: YouTube 搜索失败（' +
          (r && r.error ? ('错误 ' + ((r.error && r.error.message) || r.error)) : ('HTTP ' + ((r && r.status) || 0))) +
          ' · 查询「' + q + '」）');
      } catch (eL) { }
      return [];
    }
    var rows = [];
    try { rows = ytmParseWeb(r.json); } catch (e) { rows = []; }
    if (rows.length) {
      try { coda.log.info('relay: YouTube 搜到 ' + rows.length + ' 条（普通通道 · 查询「' + q + '」）'); } catch (eL2) { }
    }
    return rows;
  }

  /** 搜索结果 → 候选（歌名 / 艺人 / 专辑 / 时长 / 视频类型） */
  /** 3.8.4：YouTube 换了搜索结果结构——现在这一版回包里**没有 playlistItemData**
   *  （真机日志里每条响应都解析 0 条，本地拿同样的查询复现也是 0），
   *  videoId 只在 navigationEndpoint.watchEndpoint 里，菜单项里也有一条同 videoId 的。
   *  老代码只认 playlistItemData + 缩略图上的播放按钮，于是「YouTube Music 内置源」
   *  从上线起就一直在给自己返回空列表。这里改成把整条候选里第一个 watchEndpoint 挖出来。 */
  function ytmVideoIdOf(r) {
    var vid = '';
    if (!r) return vid;
    try {
      var ne = r.navigationEndpoint;
      if (ne && ne.watchEndpoint && ne.watchEndpoint.videoId) return String(ne.watchEndpoint.videoId);
    } catch (e0) { }
    try {
      ytmWalk(r, function (n) {
        if (vid) return;
        if (n && n.watchEndpoint && n.watchEndpoint.videoId) vid = String(n.watchEndpoint.videoId);
      });
    } catch (e1) { }
    return vid;
  }

  function ytmParseSearch(json) {
    var out = [];
    var seen = {};
    ytmWalk(json, function (n) {
      var r = n && n.musicResponsiveListItemRenderer;
      if (!r) return;
      var vid = '';
      try {
        vid = (r.playlistItemData && r.playlistItemData.videoId) || '';
      } catch (e0) { }
      if (!vid) vid = ytmVideoIdOf(r);
      if (!vid || seen[vid]) return;
      seen[vid] = 1;
      var type = '';
      try {
        var wep = r.overlay && r.overlay.musicItemThumbnailOverlayRenderer &&
          r.overlay.musicItemThumbnailOverlayRenderer.content &&
          r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer &&
          r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint &&
          r.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint;
        type = (wep && wep.watchEndpointMusicSupportedConfigs && wep.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig &&
          wep.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig.musicVideoType) || '';
      } catch (e2) { }
      if (!type) {
        // 3.8.4：新版把类型挂在 navigationEndpoint.watchEndpoint.watchEndpointMusicSupportedConfigs 上，
        // 老位置（缩略图播放按钮）已经没了；这里兜一遍，ATV=官方音轨、UGC=用户投稿。
        try {
          ytmWalk(r, function (n) {
            if (type) return;
            var w = n && n.watchEndpointMusicSupportedConfigs;
            if (w && w.watchEndpointMusicConfig && w.watchEndpointMusicConfig.musicVideoType) {
              type = String(w.watchEndpointMusicConfig.musicVideoType);
            }
          });
        } catch (e2b) { }
      }
      var cols = r.flexColumns || [];
      var title = ytmColText(cols[0]).join('').trim();
      if (!title) return;
      var segs = [], segNames = [];
      for (var ci = 1; ci < cols.length; ci++) {
        var pieces = ytmColPieces(cols[ci]);
        for (var pi = 0; pi < pieces.length; pi++) {
          var seg = String(pieces[pi].text || '').trim();
          if (!seg) continue;
          // 类型词那一段（歌曲/视频/單曲）不是艺人，别把它的名字当成艺人用
          var isType = /^(song|video|single|album|ep|live|歌曲|影片|單曲|專輯|单曲|专辑|单曲\/EP)$/i.test(seg);
          segs.push(seg);
          if (!isType && !segNames.length && pieces[pi].names && pieces[pi].names.length) {
            segNames = pieces[pi].names.slice();
          }
        }
      }
      var ms = 0, artists = [], album = '';
      for (var si = 0; si < segs.length; si++) {
        var sg = segs[si];
        if (/^\d{1,2}(:\d{2}){1,2}$/.test(sg)) { if (!ms) ms = ytmClockMs(sg); continue; }
        if (/^\d{4}$/.test(sg)) continue;                       // 年份
        if (/^(song|video|single|album|ep|live|歌曲|影片|單曲|專輯|单曲|专辑|单曲\/EP)$/i.test(sg)) continue;
        if (/(views|播放|次观看|观看次数)/i.test(sg)) continue;   // 播放量（视频行才有）
        if (!artists.length) {
          artists = segNames.length ? segNames
            : sg.split(/\s*(?:,|，|、|&|＆|\/|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)
              .map(function (a) { return String(a || '').trim(); })
              .filter(function (a) { return !!a; });
        } else if (!album) {
          album = sg;
        }
      }
      out.push({
        provider: 'ytm',
        id: vid,
        title: title,
        artists: artists,
        altTitles: [],
        album: album,
        ms: ms,
        ytmType: type,
      });
    });
    return out;
  }

  /** 只看标题+艺人的一轮搜索（3.7.9：查询词由 relayRanked 统一给） */
  async function ytmSearch(query, timeoutMs) {
    var q = String(query || '').trim();
    if (!q) return [];
    if (Date.now() < ytmZeroUntil) return [];       // 3.8.4：歇着，别白等一轮
    var body = {
      context: {
        client: { clientName: 'WEB_REMIX', clientVersion: YTM_SEARCH_VER, hl: 'zh-CN', gl: 'HK' },
        user: { lockedSafetyMode: false },
      },
      query: q,
    };
    // 3.8.3：真机蜂窝网下 2600ms 只够握手（日志里「relay timeout 2600ms」），
    // 这条通道本来就排在最后，多等 1.6 秒不会拖慢别的源已经回来的结果。
    var budget = Math.max(Number(timeoutMs) || 0, 4200);
    // 3.8.8：先走普通 YouTube 通道——它不登录就能回 20 条带 title/length 的候选，
    // 而下面的 WEB_REMIX 现在只剩歌手卡。这条通路成了就不再往下问。
    var webRows = await ytmSearchWeb(q, Math.min(budget, 2600));
    if (webRows.length) {
      ytmZeroStreak = 0;
      ytmZeroUntil = 0;
      return webRows;
    }
    var r = await ytmPost('search', body, budget);
    // 3.8.1：以前这里静默 return []，真机上「YouTube Music 没起作用」完全看不出是
    // 网络不通、被墙、还是解析不出来。现在三种情况各留一行，别再让它无声消失。
    if (!r || !r.ok || !r.json) {
      try {
        coda.log.warn('relay: YouTube Music 搜索失败（' +
          (r && r.error ? ('错误 ' + ((r.error && r.error.message) || r.error)) : ('HTTP ' + ((r && r.status) || 0))) +
          ' · 查询「' + q + '」）');
      } catch (eL) { }
      return [];
    }
    var rows0 = [];
    try { rows0 = ytmParseSearch(r.json); } catch (e) { rows0 = []; }
    if (!rows0.length) {
      // 3.8.3：解析 0 条＝HTTP 通了但没有可用的 musicResponsiveListItemRenderer。
      // 是 consent 页、风控空壳，还是结构变了，只有把响应开头打出来才分得清。
      // 3.8.4：补上「回包里到底有几条候选、里面有没有 videoId」——0 条时候选卡片
      // 可能全是歌手/专辑（browseEndpoint），那根本不是搜不到，是 YouTube 只给了艺人卡。
      var head0 = '', cardN = 0, vidN = 0;
      try {
        head0 = String((r && r.text) || '').replace(/\s+/g, ' ').slice(0, 160);
        ytmWalk(r.json, function (n) {
          var cc = n && n.musicResponsiveListItemRenderer;
          if (!cc) return;
          cardN++;
          if (ytmVideoIdOf(cc)) vidN++;
        });
      } catch (eH0) { head0 = ''; }
      try {
        coda.log.warn('relay: YouTube Music 搜索解析 0 条（查询「' + q + '」· HTTP ' + ((r && r.status) || 0) +
          ' · 卡片 ' + cardN + ' 条/带 videoId ' + vidN + ' 条' +
          (head0 ? (' · 响应 ' + head0) : '') + '）');
      } catch (eL2) { }
      // 连续几次都回空：这条通道现在是白的，先歇 10 分钟，别每首歌都白等 4 秒
      ytmZeroStreak++;
      if (ytmZeroStreak >= 3 && !(Date.now() < ytmZeroUntil)) {
        ytmZeroUntil = Date.now() + 10 * 60 * 1000;
        try {
          coda.log.warn('relay: YouTube Music 连续 ' + ytmZeroStreak + ' 次搜不到歌，暂停 10 分钟（只回歌手/专辑卡，解析不出可播条目）');
        } catch (eL3) { }
      }
    } else {
      ytmZeroStreak = 0;
      ytmZeroUntil = 0;
    }
    return rows0;
  }

  /** 取音频直链：ANDROID_VR 的 player，只挑 AAC/m4a */
  // 3.10.0：取流矩阵重写。真机日志证明搜索侧已经通了（YouTube 能进池 4/3/2 条），
  // 但一条地址都没拿到，而且插件自己没留下为什么 —— 这一版把「每一档客户端回了什么」
  // 一路记到 ytmLastWhy，既写进日志（warn 级，真机日志里看得见），也写进失败文案。
  // 顺序：有登录态先走网页客户端（带 Cookie 的 WEB 回明文 url，最稳）；
  // 没有或失败再问 Android/VR/iOS 三档；OK 但只给 signatureCipher 的也算失败（解不了签名）。
  var ytmLastWhy = '';
  var YTM_IOS_UA = 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)';

  /** 从 player 响应里挑一条能直接播的 AAC 音轨；挑不到时给出原因 */
  function ytmPickAudio(d) {
    var fs = (d && d.streamingData && d.streamingData.adaptiveFormats) || [];
    if (!fs.length && d && d.streamingData && d.streamingData.formats) fs = d.streamingData.formats;
    if (!fs.length) return { why: '响应里没有音轨' };
    var best = null, bestBr = 0, ciphered = 0, noAac = 0;
    for (var i = 0; i < fs.length; i++) {
      var f = fs[i] || {};
      var mime = String(f.mimeType || '');
      if (mime.indexOf('audio/') !== 0) continue;
      if (mime.indexOf('mp4a') < 0) { noAac++; continue; }   // Opus/WebM：iOS 播不了
      if (!f.url) { if (f.signatureCipher || f.cipher) ciphered++; continue; }
      var br = Number(f.bitrate) || 0;
      if (br > bestBr) { bestBr = br; best = f; }
    }
    if (!best) return { why: ciphered ? '只有加密签名音轨' : (noAac ? '只有 Opus 音轨' : '音轨都没带地址') };
    return {
      url: best.url,
      format: 'm4a',
      bitrate: bestBr,
      quality: bestBr >= 128000 ? 'exhigh' : 'standard',
      size: Number(best.contentLength) || 0,
      ytmItag: best.itag,
    };
  }

  async function ytmStream(cand, timeoutMs) {
    var id = cand && cand.id;
    if (!id) return null;
    var total = Math.max(1500, timeoutMs || 2600);
    var ck = ytmCookie();
    var guest = ytmVisitor || '';
    var tries = [];
    if (ck) {
      tries.push({ tag: '网页登录态', ua: YTM_WEB_UA, host: YTM_WEB_API, client: {
        clientName: 'WEB', clientVersion: YTM_WEB_VER, hl: 'zh-CN', gl: 'HK',
      } });
    }
    tries.push({ tag: 'Quest', ua: YTM_VR_UA, client: {
      clientName: 'ANDROID_VR', clientVersion: '1.62.27',
      deviceMake: 'Oculus', deviceModel: 'Quest 3',
      androidSdkVersion: 32, osName: 'Android', osVersion: '12', hl: 'en', gl: 'US',
    } });
    tries.push({ tag: '音乐端', ua: YTM_UA, client: {
      clientName: 'ANDROID_MUSIC', clientVersion: '7.27.51',
      androidSdkVersion: 33, osName: 'Android', osVersion: '13', hl: 'en', gl: 'US',
    } });
    tries.push({ tag: 'iOS', ua: YTM_IOS_UA, client: {
      clientName: 'IOS', clientVersion: '19.45.4',
      deviceMake: 'Apple', deviceModel: 'iPhone16,2',
      osName: 'iPhone', osVersion: '18.1.0.22B83', hl: 'en', gl: 'US',
    } });
    var why = '';
    for (var ti = 0; ti < tries.length; ti++) {
      var cl = tries[ti].client;
      if (guest && !ck) cl.visitorData = guest;      // 游客身份能降低人机验证概率
      var rr = await ytmPost('player', {
        context: { client: cl },
        videoId: id,
        contentCheckOk: true,
        racyCheckOk: true,
      }, Math.max(1200, Math.round(total / tries.length)), tries[ti].ua, tries[ti].host);
      var stt = (rr && rr.json && rr.json.playabilityStatus && rr.json.playabilityStatus.status) || '';
      if (rr && rr.json && (!stt || stt === 'OK')) {
        var picked = ytmPickAudio(rr.json);
        if (picked && picked.url) { ytmLastWhy = ''; return picked; }
        why = tries[ti].tag + '：' + ((picked && picked.why) || '没给地址');
      } else {
        var reason = (rr && rr.json && rr.json.playabilityStatus && rr.json.playabilityStatus.reason) || '';
        why = tries[ti].tag + '：' + (stt || ((rr && rr.status) ? ('HTTP ' + rr.status) : '无响应')) +
          (reason ? ('（' + String(reason).slice(0, 24) + '）') : '');
        if (stt === 'LOGIN_REQUIRED') ytmGateAt = Date.now();
      }
      try { coda.log.warn('relay: YouTube 取流 ' + id + ' 未成 —— ' + why); } catch (eW) { }
    }
    ytmLastWhy = why;
    return null;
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
          : name === 'ytm' ? ytmSearch(queries[q], timeoutMs)
          : miguSearch(queries[q], timeoutMs);
        tasks.push(pr.then((function (key) {
          return function (rows) {
            searchMemSet(key, rows);
            addRows(rows);
          };
        })(memKey), function () { }));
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
  async function relayRanked(item, timeoutMs, budgetMs, providers, noCross) {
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
    var titleTask = noCross ? null : relayCrossMeta(item, 2600).catch(function () { return null; });
    var titlesFrom = function (v) { return (v && v.titles) || (Array.isArray(v) ? v : []); };

    var queries = [];
    if (primary) queries.push(bare + ' ' + relayToSimplified(primary));
    if (bare && queries.indexOf(bare) < 0) queries.push(bare);
    if (!queries.length) queries.push(want.title);

    // 2.4.9：第一轮查询立刻发出去（不为了换名字多等一秒），同时并行等跨区标题。
    // 跨区名到了、而且确实换了语言，就「同一时刻」追加一轮本地名查询；
    // 名字没变（英文歌在哪个区都叫英文）就什么都不追加，延迟和以前一样。
    var aliasName = relayArtistQueryAlias(primary);
    var aliasTask = aliasName
      ? neteaseSearch(bare + ' ' + relayToSimplified(aliasName), Math.min(timeoutMs || 2600, 2200)).catch(function () { return []; })
      : null;
    var poolTask = relayQueryPool(queries, Math.min(timeoutMs || 2600, 2600), providers, want, 900);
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
    var pool = await poolTask;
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
    { id: "xinghai", label: "星海", src: "/*!\n * @name         星海音乐源\n * @description  GDAPI | 聚合 | ChKSz API | 全平台支持 24bit FLAC；QQ 音源部分时段不可用（会尽量维持）｜建议与反馈：https://yy.kxwa.top/survey.php?k=192ee708d4721bc9077f8f1738296c1b\n * @version      v3.2.23\n * @author       万去了了 / 科学大魔王\n * @homepage     https://zddyr.top/\n * @see          http://gc.kxwa.top/\n * @lastUpdate   2026-12-07\n * @update       旧域名已被注册局封禁（原因不详，暂未收到邮件通知），必须更新到本版才能继续使用；如仍失败请加 QQ 群 1137764231\n * @qqgroup      1137764231（星海音乐 & 科网技术交流群）\n * @license      仅供学习交流，请支持正版\n */\n\nconst { EVENT_NAMES, request, on, send, env } = globalThis.lx;\n\n// ==================== 用户配置区域 ====================\nconst KW_DECRYPT_PROXY = {\n    url: '',\n    allowEncryptedLossless: false,\n    urlParamName: 'url',\n    ekeyParamName: 'ekey',\n};\n\nconst CHKSZ_CONFIG = {\n    apikey: '',\n    enableNetease: true,\n    enableQQ: true,\n};\n\n// 卡密：预留（暂不启用）\nconst LICENSE_CONFIG = {\n    code: '',\n};\n// ====================================================\n\nconst URL_CONFIG = {\n    domains: {\n        primary: 'yy.kxwa.top',         // 主 API（旧域名被注册局封禁，统一走这个）\n        middle:  'yy.kxwa.top',         // 兼容字段：与主域名一致（不再使用旧域名）\n        backup:  'yy.kxwa.top',         // 备用：与主一致\n        gdStudio: 'music-api.gdstudio.xyz',\n        chkszNew: 'api.chksz.com'\n    },\n    paths: {\n        backend: '/lx/api/',\n        version: '/lx/versionh2.php',\n        update: '/lx/vers.php',\n        ip: '/ip.php',\n        gdApi: '/api.php',\n        chkszNetease: '/api/163_music',\n        chkszQQ: '/api/qq_music'\n    },\n    gdParams: 'use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light'\n};\n\nconst buildUrl = (domainKey, pathKey, extraQuery = '') => {\n    const domain = URL_CONFIG.domains[domainKey];\n    const path = URL_CONFIG.paths[pathKey];\n    if (!domain || !path) throw new Error(`URL配置错误: ${domainKey} / ${pathKey}`);\n    let url = `https://${domain}${path}`;\n    if (extraQuery) {\n        if (extraQuery.startsWith('&') && !path.includes('?')) {\n            url += '?' + extraQuery.substring(1);\n        } else {\n            url += extraQuery;\n        }\n    }\n    return url;\n};\n\n// 主域名在部分地区会被 DNS 污染/拦截：网络失败或 5xx 时自动切到备用域名重试一次。\n// 只作用于主 API 域名的请求，第三方接口（GD / ChkSz）不受影响。\n// 自有 API 域名：统一走 yy.kxwa.top（旧域名已被注册局封禁，回退列表自动去重）\n// 触发条件：网络错误 / 无响应 / 5xx；第三方接口（GD / ChkSz）不参与。\nconst API_HOSTS = Array.from(new Set([\n    URL_CONFIG.domains.primary,\n    URL_CONFIG.domains.middle,\n    URL_CONFIG.domains.backup,\n]));\n\n/** 按 URL 当前所在级别，生成「本级 + 后面所有兜底级别」的尝试序列 */\nconst fallbackChain = (url) => {\n    const idx = API_HOSTS.findIndex((h) => h && url.includes(h));\n    if (idx < 0) return [url];\n    const host = API_HOSTS[idx];\n    return API_HOSTS.slice(idx).map((h) => url.replace(host, h));\n};\n\nconst requestWithFallback = (url, options, callback) => {\n    const chain = [...new Set(fallbackChain(url))].filter(Boolean);\n    if (chain.length <= 1) return request(url, options, callback);\n    const tryAt = (i) => {\n        request(chain[i], options, (err, resp) => {\n            const failed = !!err || !resp ||\n                (typeof resp.statusCode === 'number' && resp.statusCode >= 500);\n            if (!failed || i + 1 >= chain.length) return callback(err, resp);\n            tryAt(i + 1);\n        });\n    };\n    tryAt(0);\n};\n\nconst SCRIPT_VERSION = 'v3.2.23';\nconst SCRIPT_NAME = 'XingHaiMusicSource';\nconst SOURCE_MAP = { tx: 'qq', mg: 'migu', kw: 'kw', kg: 'kg', qs: 'qs' };\nconst PLATFORM_NAMES = { wy: '网易云音乐', tx: 'QQ音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐', qs: '汽水音乐' };\nconst MUSIC_QUALITIES = {\n    wy: ['128k','320k','flac','hires','atmos','master'],\n    tx: ['128k','192k','320k','flac','hires','atmos','atmos_plus','master'],\n    // 上游没有真母带：master / hires 与 flac 拿到的是同一个文件（16bit/44.1kHz），\n    // 有全景声资源的曲子还会给 4 声道有损 Ogg，兼容性反而更差。最高只留无损。\n    kw: ['128k','320k','flac'],\n    kg: ['128k','320k','flac','hires','atmos','master'],\n    mg: ['128k','320k','flac'],\n    qs: ['128k','320k','flac','spatial','hires']\n};\n\nconst CHKSZ_NETEASE_LEVEL_MAP = {\n    '128k': 'standard', '320k': 'exhigh', 'flac': 'lossless',\n    'hires': 'hires', 'atmos': 'jymaster', 'master': 'jymaster'\n};\n\nconst CHKSZ_QQ_SIZE_MAP = {\n    '128k': '128k', '192k': '320k', '320k': '320k',\n    'flac': 'flac', 'hires': 'hires',\n    'atmos': 'master', 'atmos_plus': 'master', 'master': 'master'\n};\n\nconst GD_BR_MAP = { '128k':'128', '320k':'320', 'flac':'740', 'hires':'999' };\nconst GD_SUPPORTED_QUALITIES = new Set(['128k','320k','flac','hires']);\n\nconst TOKEN_TTL = 4 * 60 * 1000;   // 服务端有效期 5 分钟，本地提前 1 分钟换新，避开边界过期\n\nlet userIp = null;\nlet userToken = '';\nlet tokenTimestamp = 0;\nlet clientHeader = '';\nlet deviceId = '';\nlet availablePlatforms = [];\nconst extraCache = new Map();\n\n// -------------------- 工具函数 --------------------\nfunction isBuffer(obj) {\n    return obj && typeof obj === 'object' &&\n        ((typeof Buffer !== 'undefined' && Buffer.isBuffer(obj)) ||\n        (typeof obj.constructor === 'function' && obj.constructor.name === 'Buffer'));\n}\n\nfunction safeParseBody(body) {\n    if (typeof body === 'string') {\n        const trimmed = body.trim();\n        if (/^[{[\"]/.test(trimmed)) { try { return JSON.parse(trimmed); } catch (e) {} }\n        return body;\n    }\n    if (typeof body === 'object' && body !== null) {\n        try { if (typeof body.toString === 'function' && body.toString() !== '[object Object]') body = body.toString('utf-8'); } catch (e) {}\n        if (typeof body === 'object' && !isBuffer(body)) return body;\n    }\n    try {\n        if (isBuffer(body)) {\n            if (globalThis.lx?.utils?.buffer?.bufToString) body = globalThis.lx.utils.buffer.bufToString(body, 'utf-8');\n            else if (typeof Buffer !== 'undefined') body = Buffer.from(body).toString('utf-8');\n            else body = String(body);\n        }\n    } catch (e) {}\n    if (typeof body === 'string') {\n        const trimmed = body.trim();\n        if (/^[{[\"]/.test(trimmed)) { try { return JSON.parse(trimmed); } catch (e) {} }\n    }\n    return body;\n}\n\nfunction safeBase64Encode(str) {\n    try {\n        if (globalThis.lx?.utils?.buffer?.from) {\n            const buf = globalThis.lx.utils.buffer.from(str, 'utf-8');\n            return globalThis.lx.utils.buffer.bufToString(buf, 'base64');\n        }\n        if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf-8').toString('base64');\n        return btoa(unescape(encodeURIComponent(str)));\n    } catch (e) {\n        return str;\n    }\n}\n\nfunction simpleGetQueryParam(url, key) {\n    if (typeof url !== 'string' || !url) return null;\n    const qIdx = url.indexOf('?');\n    if (qIdx < 0) return null;\n    let query = url.substring(qIdx + 1);\n    const hashIdx = query.indexOf('#');\n    if (hashIdx >= 0) query = query.substring(0, hashIdx);\n    const pairs = query.split('&');\n    for (const p of pairs) {\n        const eq = p.indexOf('=');\n        if (eq < 0) continue;\n        if (p.substring(0, eq) === key) {\n            try { return decodeURIComponent(p.substring(eq + 1)); } catch (e) { return p.substring(eq + 1); }\n        }\n    }\n    return null;\n}\n\nfunction generateDeviceId() {\n    return 'lx-online-' + Math.random().toString(36).substring(2, 8) + Date.now().toString(36).slice(-4);\n}\n\nfunction buildClientHeader() {\n    let deviceType = 'unknown';\n    try {\n        const p = (env?.platform || '').toLowerCase();\n        if (p.includes('android')) deviceType = 'Android';\n        else if (p.includes('ios')) deviceType = 'iOS';\n        else if (p.includes('win')) deviceType = 'Windows';\n        else if (p.includes('mac')) deviceType = 'macOS';\n        else if (p.includes('linux')) deviceType = 'Linux';\n    } catch (e) {}\n    return `${SCRIPT_NAME}/${SCRIPT_VERSION} (${deviceType})`;\n}\n\n// 令牌只能由服务器签发（/lx/api/token.php）。\n// 以前是本地拼一段 base64 就当令牌，服务端从 2026-11 起不再承认这种自签令牌，\n// 必须拿服务器用私有密钥签出的 xh3. 令牌，否则一律 403。\nlet tokenPromise = null;\n\nfunction fetchServerToken() {\n    if (!deviceId) deviceId = generateDeviceId();\n    const url = `${buildUrl('primary', 'backend')}token.php?device_id=${encodeURIComponent(deviceId)}`;\n    return new Promise((resolve) => {\n        requestWithFallback(url, {\n            method: 'GET',\n            timeout: 6000,\n            headers: { 'User-Agent': 'lx-music', 'X-Client': clientHeader || 'LX-Music-Mobile' }\n        }, (err, resp) => {\n            if (err) return resolve('');\n            try {\n                const b = safeParseBody(resp.body);\n                const tk = b && b.data && b.data.token;\n                resolve(typeof tk === 'string' ? tk : '');\n            } catch (e) { resolve(''); }\n        });\n    });\n}\n\nasync function ensureTokenFresh(force = false) {\n    if (!force && userToken && (Date.now() - tokenTimestamp) <= TOKEN_TTL) return;\n    if (!tokenPromise) tokenPromise = fetchServerToken();\n    let tk = '';\n    try { tk = await tokenPromise; } catch (e) { tk = ''; }\n    tokenPromise = null;\n    if (tk) {\n        userToken = tk;\n        tokenTimestamp = Date.now();\n    }\n}\n\n// 服务端判定令牌不可用（过期 / 换网导致 IP 不符 / 非服务器签发）时刷新一次重试\nfunction needRefreshToken(resp) {\n    const a = resp && resp.body && resp.body.auth;\n    if (!a) return false;\n    if (a.tk_mismatch === true) return true;\n    if (a.device_id === 'untrusted-token' || a.tk_error) return true;\n    return false;\n}\n\n// 所有请求都必须带服务器签发的令牌。\n// 拿不到令牌就不发请求 —— 没有令牌的请求服务端一律按未授权处理，\n// 与其发出去被拒，不如把原因直接抛给上层。\nconst httpFetch = async (url, options = {}, retried = false) => {\n    await ensureTokenFresh();\n    if (!userToken) throw new Error('获取服务器令牌失败，请检查网络后重试');\n    const headers = { ...(options.headers || {}) };\n    headers['X-Token'] = userToken;\n    if (clientHeader) headers['X-Client'] = clientHeader;\n    const code = (LICENSE_CONFIG.code || '').trim();\n    if (code) headers['X-License'] = code;\n    if (!headers['User-Agent']) headers['User-Agent'] = 'lx-music';\n    const out = await new Promise((resolve, reject) => {\n        requestWithFallback(url, { ...options, headers }, (err, resp) => {\n            if (err) return reject(err);\n            resolve({ body: safeParseBody(resp.body), statusCode: resp.statusCode, headers: resp.headers || {} });\n        });\n    });\n    if (!retried && needRefreshToken(out)) {\n        userToken = '';\n        tokenTimestamp = 0;\n        tokenPromise = null;\n        await ensureTokenFresh(true);\n        return httpFetch(url, options, true);\n    }\n    return out;\n};\n\nfunction mapQuality(target, avail) {\n    const pm = {\n        '臻品母带': 'jymaster', '臻品音质2.0': 'sky', '臻品音质AI': 'jyeffect',\n        '臻品音质': 'jyeffect', 'Hires 无损24-Bit': 'hires', 'Hi-Res': 'hires',\n        'FLAC': 'flac', '320k': '320k', '192k': '192k', '128k': '128k',\n        '空间音频': 'spatial', 'Spatial': 'spatial'\n    };\n    if (avail.includes(target)) return target;\n    const m = pm[target]; if (m && avail.includes(m)) return m;\n    const order = ['jymaster', 'sky', 'jyeffect', 'hires', 'flac24bit', 'spatial', 'master', 'flac', '320k', '192k', '128k'];\n    for (const q of order) if (avail.includes(q)) return q;\n    return avail[0] || '128k';\n}\n\n// -------------------- 酷我加密链接处理 --------------------\nfunction processKwEncryptedUrl(data, source) {\n    if (source !== 'kw' || !KW_DECRYPT_PROXY.allowEncryptedLossless) {\n        return data?.url || '';\n    }\n    let ekey = null;\n    if (data?.ekey) {\n        ekey = typeof data.ekey === 'string' ? data.ekey.trim() : String(data.ekey).trim();\n    }\n    if (!ekey && data?.url && typeof data.url === 'string') {\n        ekey = simpleGetQueryParam(data.url, 'ekey');\n    }\n    if (!ekey || !KW_DECRYPT_PROXY.url) {\n        return data?.url || '';\n    }\n    const rawUrl = typeof data.url === 'string' ? data.url : String(data.url);\n    try {\n        return `${KW_DECRYPT_PROXY.url}?${KW_DECRYPT_PROXY.urlParamName}=${encodeURIComponent(rawUrl)}&${KW_DECRYPT_PROXY.ekeyParamName}=${encodeURIComponent(ekey)}`;\n    } catch (e) {\n        return rawUrl;\n    }\n}\n\n// -------------------- 网络接口 --------------------\nasync function fetchIp() {\n    try {\n        const r = await httpFetch(buildUrl('primary', 'ip'), { timeout: 3000 });\n        if (r.body?.ip) {\n            userIp = r.body.ip;\n        }\n    } catch (e) {}\n}\n\nasync function getWyChkszUrl(id, quality) {\n    const level = CHKSZ_NETEASE_LEVEL_MAP[quality];\n    if (!level) throw new Error('chksz不支持该品质');\n    const url = `https://${URL_CONFIG.domains.chkszNew}${URL_CONFIG.paths.chkszNetease}?id=${id}&level=${level}&apikey=${encodeURIComponent(CHKSZ_CONFIG.apikey)}`;\n    const resp = await httpFetch(url, { headers: { 'User-Agent': 'LX-Music-Mobile' }, timeout: 8000 });\n    if (resp.statusCode !== 200 || resp.body.code !== 200 || !resp.body.data?.url) {\n        throw new Error(`chksz网易失败(${resp.statusCode}): ${resp.body?.msg || '未返回url'}`);\n    }\n    return { url: resp.body.data.url, lyric: null, cover: resp.body.data.picUrl || null };\n}\n\nasync function getTxChkszUrl(musicInfo, quality) {\n    const size = CHKSZ_QQ_SIZE_MAP[quality];\n    if (!size) throw new Error('chksz不支持该品质');\n    const mid = musicInfo.songmid || musicInfo.id;\n    if (!mid) throw new Error('缺少QQ mid');\n    const url = `https://${URL_CONFIG.domains.chkszNew}${URL_CONFIG.paths.chkszQQ}?mid=${mid}&size=${size}&type=json&apikey=${encodeURIComponent(CHKSZ_CONFIG.apikey)}`;\n    const resp = await httpFetch(url, { headers: { 'User-Agent': 'LX-Music-Mobile' }, timeout: 8000 });\n    if (resp.statusCode !== 200 || resp.body.code !== 200 || !resp.body.url) {\n        throw new Error(`chksz QQ失败(${resp.statusCode}): ${resp.body?.msg || '未返回url'}`);\n    }\n    return { url: resp.body.url, lyric: resp.body.lrc || null, cover: resp.body.cover || null };\n}\n\nasync function getWyGDUrl(id, q) {\n    const br = GD_BR_MAP[q] || '320';\n    const url = buildUrl('gdStudio', 'gdApi', `&${URL_CONFIG.gdParams}&types=url&source=netease&id=${id}&br=${br}`);\n    let resp = await httpFetch(url, { headers: { 'User-Agent': 'LX-Music-Mobile' }, timeout: 8000 });\n    if (q === 'hires' && (resp.statusCode !== 200 || !resp.body.url)) {\n        const fallbackUrl = buildUrl('gdStudio', 'gdApi', `&${URL_CONFIG.gdParams}&types=url&source=netease&id=${id}&br=740`);\n        resp = await httpFetch(fallbackUrl, { headers: { 'User-Agent': 'LX-Music-Mobile' }, timeout: 8000 });\n    }\n    if (resp.statusCode !== 200 || !resp.body.url) {\n        throw new Error(`GD接口状态${resp.statusCode}，未返回音频`);\n    }\n    return { url: resp.body.url, lyric: null, cover: null };\n}\n\n// 自建后端接口（通用）\nasync function getUrlFromBackend(source, musicInfo, quality) {\n    const backendSource = SOURCE_MAP[source] || source;\n    const baseUrl = buildUrl('primary', 'backend');\n    const params = {};\n    if (backendSource === 'kg') {\n        const types = musicInfo._types || {};\n        params.source = 'kg';\n        params.quality = quality || '';\n        params.songmid = musicInfo.songmid || musicInfo.id || '';\n        params.albumId = musicInfo.albumId || '';\n        params.mainHash = musicInfo.hash || '';\n        if (types[quality]?.hash) params.hash = types[quality].hash;\n    } else {\n        params.source = backendSource;\n        params.name = musicInfo.name || '';\n        params.singer = musicInfo.singer || '';\n        params.songmid = musicInfo.songmid || musicInfo.id || '';\n        params.interval = musicInfo.interval || '';\n        params.albumName = musicInfo.albumName || musicInfo.album || '';\n        params.quality = quality || '';\n    }\n    const query = Object.keys(params).map(k => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join('&');\n    const url = `${baseUrl}?${query}`;\n    const resp = await httpFetch(url, { method: 'GET', timeout: 8000 });\n\n    if (resp.statusCode !== 200) throw new Error(`后端接口状态${resp.statusCode}`);\n\n    const data = resp.body;\n    if (data.code !== 200) throw new Error(data.msg || '后端无可用链接');\n\n    // 汽水音乐专用分支 —— 抖音加密流\n    if (backendSource === 'qs') {\n        const d = data.data || {};\n        let streamUrl = d.url || '';\n\n        if (streamUrl && d.key && !/[?&]key=/.test(streamUrl)) {\n            streamUrl += (streamUrl.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(d.key);\n        }\n\n        if (!streamUrl) streamUrl = d.source_url || '';\n        if (!streamUrl) throw new Error('汽水后端未返回流媒体链接');\n\n        return {\n            url: streamUrl,\n            lyric: d.lyric || d.lrc || null,\n            cover: d.cover || d.picture || d.album_pic || null,\n        };\n    }\n\n    if (!data.url) throw new Error(data.msg || '后端无可用链接');\n    const finalUrl = processKwEncryptedUrl(data, backendSource);\n    return { url: finalUrl, lyric: data.lrc || null, cover: data.picture || null };\n}\n\n// -------------------- 核心：获取音乐URL --------------------\nasync function fetchMusicUrl(source, musicInfo, quality) {\n    const id = musicInfo.hash ?? musicInfo.songmid ?? musicInfo.id;\n    if (!id) throw new Error('缺少 songId');\n    let actualQuality = mapQuality(quality, MUSIC_QUALITIES[source] || ['128k','320k','flac']);\n\n    if (source === 'kw' && !KW_DECRYPT_PROXY.allowEncryptedLossless) {\n        actualQuality = mapQuality(quality, ['128k','320k','flac']);\n    }\n\n    let result = { url: '', lyric: null, cover: null };\n    let lastError = '';\n    const chkszEnabled = !!(CHKSZ_CONFIG.apikey && CHKSZ_CONFIG.apikey.trim());\n\n    // --- 酷我音乐 ---\n    if (source === 'kw') {\n        // 统一走本站取链：音质兜底、短链签名、加密解密都在服务端完成，\n        // 插件里不再直连酷我，避免本地链路失效时整首放不出来。\n        try {\n            result = await getUrlFromBackend('kw', musicInfo, actualQuality);\n        } catch (e) {\n            lastError = `酷我取链失败: ${e.message}`;\n        }\n    }\n    // --- 网易云音乐 ---\n    else if (source === 'wy') {\n        if (chkszEnabled && CHKSZ_CONFIG.enableNetease) {\n            try {\n                result = await getWyChkszUrl(id, actualQuality);\n            } catch (e) {\n                lastError = `chksz网易失败: ${e.message}`;\n            }\n        }\n\n        if (!result.url) {\n            try {\n                result = await getUrlFromBackend('wy', musicInfo, actualQuality);\n            } catch (e) {\n                lastError = `后端聚合失败: ${e.message}`;\n            }\n        }\n\n        if (!result.url && GD_SUPPORTED_QUALITIES.has(actualQuality)) {\n            try {\n                result = await getWyGDUrl(id, actualQuality);\n            } catch (e) {\n                lastError = `GD接口失败: ${e.message}`;\n            }\n        }\n    }\n    // --- QQ 音乐 ---\n    else if (source === 'tx') {\n        if (chkszEnabled && CHKSZ_CONFIG.enableQQ) {\n            try {\n                result = await getTxChkszUrl(musicInfo, actualQuality);\n            } catch (e) { lastError = `chksz QQ失败: ${e.message}`; }\n        }\n\n        if (!result.url) {\n            try {\n                result = await getUrlFromBackend(source, musicInfo, actualQuality);\n            } catch (e) { lastError = `后端失败: ${e.message}`; }\n        }\n\n        if (!result.url) {\n            lastError = 'QQ 音乐音源部分时段不可用（上游接口收紧），会尽量维持；'\n                + '建议优先使用网易云 / 酷狗 / 酷我 / 咪咕'\n                + (lastError ? `｜${lastError}` : '');\n        }\n    }\n    // --- 汽水音乐 ---\n    else if (source === 'qs') {\n        try {\n            result = await getUrlFromBackend('qs', musicInfo, actualQuality);\n        } catch (e) {\n            lastError = `汽水后端失败: ${e.message}`;\n        }\n    }\n    // --- 其他平台 ---\n    else {\n        try {\n            result = await getUrlFromBackend(source, musicInfo, actualQuality);\n        } catch (e) { lastError = `后端失败: ${e.message}`; }\n    }\n\n    extraCache.set(id, { lyric: result.lyric, cover: result.cover });\n\n    const trimmedUrl = typeof result.url === 'string' ? result.url.trim() : '';\n    if (typeof result.url !== 'string' || trimmedUrl.length < 1 || !trimmedUrl.match(/^https?:\\/\\//i)) {\n        throw new Error(lastError || '获取播放链接失败');\n    }\n\n    return trimmedUrl;\n}\n\n// -------------------- 更新检查 --------------------\nasync function checkUpdate() {\n    // 连不上更新服务时给用户一个明确提示，避免静默失败让人误以为已是最新。\n    const manualUpdateUrl = 'https://' + URL_CONFIG.domains.primary + URL_CONFIG.paths.update;\n    const alertManual = () => {\n        try {\n            send(EVENT_NAMES.updateAlert, {\n                log: '无法连接到服务器，请手动查看更新',\n                updateUrl: manualUpdateUrl\n            });\n        } catch (_) {}\n    };\n    try {\n        const resp = await httpFetch(\n            buildUrl('primary', 'version') + '?ver=' + encodeURIComponent(SCRIPT_VERSION),\n            { timeout: 5000 }\n        );\n        if (resp.statusCode === 200 && resp.body && resp.body.update_url) {\n            send(EVENT_NAMES.updateAlert, {\n                log: resp.body.changelog || resp.body.message || `发现新版本 ${resp.body.version || ''}`,\n                updateUrl: resp.body.update_url\n            });\n        } else if (resp.statusCode !== 200) {\n            // 服务返回异常状态（5xx 等），同样视为更新服务不可用\n            alertManual();\n        }\n    } catch (e) {\n        // 网络层连不上（DNS / 超时 / 拿不到令牌）时提示手动查看更新\n        alertManual();\n    }\n}\n\n// -------------------- 启动连通性自检 --------------------\n// 启动时并行探测配置里的所有域名，把状态/耗时直接打到日志，方便排查 DNS 与网络问题。\n// 用裸 request（不带令牌），只测连通性；成功失败都不影响插件初始化。\nasync function probeDomains() {\n    const entries = Object.keys(URL_CONFIG.domains).map((key) => [key, URL_CONFIG.domains[key]]);\n    const tasks = entries.map(([key, host]) => new Promise((resolve) => {\n        const url = `https://${host}/`;\n        const t0 = Date.now();\n        let done = false;\n        let timer = null;\n        const finish = (line) => {\n            if (done) return;\n            done = true;\n            if (timer) { try { clearTimeout(timer); } catch (e) {} }\n            try { console.log(line); } catch (e) {}\n            resolve(line);\n        };\n        try { timer = setTimeout(() => finish(`[星海连通性] ${key}(${host}): 超时(>3.5s)`), 3500); } catch (e) {}\n        request(url, { method: 'GET', timeout: 3000, headers: { 'User-Agent': 'lx-music' } }, (err, resp) => {\n            const ms = Date.now() - t0;\n            if (err) return finish(`[星海连通性] ${key}(${host}): 失败 - ${err.message || err} (${ms}ms)`);\n            finish(`[星海连通性] ${key}(${host}): HTTP ${resp && resp.statusCode} (${ms}ms)`);\n        });\n    }));\n    try { await Promise.all(tasks); } catch (e) {}\n}\n\n// -------------------- 事件处理 --------------------\non(EVENT_NAMES.request, async ({ action, source, info }) => {\n    if (!source || !MUSIC_QUALITIES[source]) throw new Error(`不支持的音乐源: ${source}`);\n\n    if (action === 'musicUrl') {\n        if (!info?.musicInfo || !info.type) throw new Error('参数不完整');\n        return fetchMusicUrl(source, info.musicInfo, info.type);\n    }\n\n    const id = info?.musicInfo?.hash ?? info?.musicInfo?.songmid ?? info?.musicInfo?.id;\n    const cached = extraCache.get(id);\n    if (action === 'lyric') return cached?.lyric ? { lyric: cached.lyric, tlyric: '' } : null;\n    if (action === 'pic') return cached?.cover || null;\n    throw new Error(`不支持的操作: ${action}`);\n});\n\n// -------------------- 启动 --------------------\n(async () => {\n    deviceId = generateDeviceId();\n    clientHeader = buildClientHeader();\n    ensureTokenFresh();\n    availablePlatforms = ['wy', 'tx', 'kg', 'kw', 'mg', 'qs'];\n    const sources = {};\n    availablePlatforms.forEach(p => { sources[p] = { name: PLATFORM_NAMES[p], type: 'music', actions: ['musicUrl', 'lyric', 'pic'], qualitys: MUSIC_QUALITIES[p] }; });\n    send(EVENT_NAMES.inited, { openDevMode: false, status: true, sources });\n    probeDomains();\n    fetchIp();\n    checkUpdate();\n})();" },
    { id: "anny", label: "安妮", src: "/**\n * @name 安妮独家音源 v7 洛雪版（QQ 修复）\n * @description 安妮独家音源 V7 移植到洛雪的音乐源\n * @version 7.0.1\n * @author 电狗（原音源）/ 移植：风宝 / QQ 修复：-\n *\n * 7.0.1 变更：\n *   - 修复 QQ 音乐取链必定失败：tx 的 rid 改为 songmid 优先（原来错传 strMediaMid）\n *   - 业务性失败不再反复重试，报错从 ~13.6s 缩短到 ~1s\n */\n\n// ============================================================\n// 说明：本文件由「安妮独家音源 v7.js」转换而来。\n//\n// V7 原版把业务逻辑封在安妮专属的宿主握手锁后面：\n//   必须存在 lx.__annieHs（端口 + key），并向 /heartbeat 心跳成功才肯注册。\n// 剥掉那层握手后，V7 的真实业务其实就是一个标准洛雪(lx)自定义源：\n//   - kg / tx / wy 走海棠网关 https://musicserver.haitangw.cc/v1\n//   - kw 直连酷我 nmobi 接口\n// 本移植版保留上述全部上游与签名算法，只补齐洛雪官方自定义源的接口契约。\n// ============================================================\n\nconst { EVENT_NAMES, request, on, send, env, version } = globalThis.lx;\nconst cryptoApi = globalThis.lx.utils && globalThis.lx.utils.crypto;\n\n// 洛雪只提供 4 档音质，原版多余档位（atmos/master/hires 等）统一折叠\nconst QUALS = ['128k', '320k', 'flac', 'flac24bit'];\n\n// 海棠网关：kg/tx/wy 的取链上游\nconst GW = {\n  appId: 'qingmusic-android',\n  appVersion: '1.4.0',\n  key: 'qm-gw-7c1f4e9a2b8d5360e1a7c4f9b2d8036c',\n  base: 'https://musicserver.haitangw.cc/v1',\n  ticketPath: '/gateway/ticket',\n  resolvePath: '/music/resolve-url',\n};\n\n// 海棠网关 level 档位映射（与 V7 原版 q70nx 一致）\nconst GW_LEVEL = {\n  kg: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires' },\n  tx: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'lossless' },\n  wy: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'lossless' },\n};\n\n// 酷我直连档位映射（与 V7 原版 q70nV 一致）\nconst KW_BR = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac', flac24bit: '4000kflac' };\n\n// ---------------- 基础工具 ----------------\n\n// 生成十六进制随机串；宿主 randomBytes 返回 Buffer，需要转 hex\nconst randomHex = (len) => {\n  if (cryptoApi && typeof cryptoApi.randomBytes === 'function') {\n    try {\n      const raw = cryptoApi.randomBytes(Math.ceil(len / 2));\n      if (typeof raw === 'string') {\n        // 少数实现直接返回字符串，过滤非 hex 字符\n        const s = raw.replace(/[^0-9a-f]/gi, '').toLowerCase();\n        if (s.length >= len) return s.slice(0, len);\n      } else if (raw && typeof raw.length === 'number') {\n        let out = '';\n        for (let i = 0; i < raw.length && out.length < len; i++) {\n          out += (raw[i] & 0xff).toString(16).padStart(2, '0');\n        }\n        if (out.length >= len) return out.slice(0, len);\n      }\n    } catch (e) {}\n  }\n  let out = '';\n  const chars = '0123456789abcdef';\n  for (let i = 0; i < len; i++) out += chars.charAt(Math.floor(Math.random() * 16));\n  return out;\n};\n\n// 32 位右旋（SHA-256 标准使用的 ROTR）\nconst rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;\n\n// 字符串转 UTF-8 字节\nconst utf8Bytes = (str) => {\n  const bytes = [];\n  for (let i = 0; i < str.length; i++) {\n    const c = str.charCodeAt(i);\n    if (c < 0x80) bytes.push(c);\n    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));\n    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {\n      const d = str.charCodeAt(++i);\n      if (d >= 0xdc00 && d <= 0xdfff) {\n        const cp = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);\n        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));\n      } else {\n        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));\n        i--;\n      }\n    } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));\n  }\n  return bytes;\n};\n\n// SHA-256（字节输入，纯 JS 实现，避免依赖宿主 crypto）\nconst sha256Bytes = (inputBytes) => {\n  const K = [\n    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,\n    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,\n    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,\n    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,\n    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,\n    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,\n    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,\n    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,\n  ];\n  // 入参已是 UTF-8 字节数组\n  let bytes = inputBytes.slice();\n  const bitLen = bytes.length * 8;\n  bytes.push(0x80);\n  while (bytes.length % 64 !== 56) bytes.push(0);\n  // 64 位长度（高 32 位在本场景为 0）\n  bytes.push(0, 0, 0, 0, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);\n\n  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;\n  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;\n  const w = new Array(64);\n\n  for (let off = 0; off < bytes.length; off += 64) {\n    for (let t = 0; t < 16; t++) {\n      const i = off + t * 4;\n      w[t] = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;\n    }\n    for (let t = 16; t < 64; t++) {\n      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);\n      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);\n      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;\n    }\n    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;\n    for (let t = 0; t < 64; t++) {\n      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);\n      const ch = (e & f) ^ (~e & g);\n      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;\n      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);\n      const maj = (a & b) ^ (a & c) ^ (b & c);\n      const t2 = (S0 + maj) >>> 0;\n      h = g; g = f; f = e; e = (d + t1) >>> 0;\n      d = c; c = b; b = a; a = (t1 + t2) >>> 0;\n    }\n    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;\n    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;\n  }\n  return [h0, h1, h2, h3, h4, h5, h6, h7]\n    .map((x) => x.toString(16).padStart(8, '0'))\n    .join('');\n};\n\n// sha256Bytes 返回 64 位 hex 字符串\nconst sha256Hex = (str) => sha256Bytes(utf8Bytes(str));\n\n// HMAC-SHA256，按 RFC 2104 用字节级实现，返回 hex\nconst hmac = (key, data) => {\n  let keyBytes = utf8Bytes(key);\n  if (keyBytes.length > 64) {\n    const kh = sha256Bytes(keyBytes);\n    keyBytes = [];\n    for (let i = 0; i < kh.length; i += 2) keyBytes.push(parseInt(kh.substr(i, 2), 16));\n  }\n  const k = new Array(64).fill(0);\n  for (let i = 0; i < keyBytes.length; i++) k[i] = keyBytes[i];\n\n  const inner = [];\n  const outer = [];\n  for (let i = 0; i < 64; i++) {\n    inner.push(k[i] ^ 0x36);\n    outer.push(k[i] ^ 0x5c);\n  }\n  const innerHex = sha256Bytes(inner.concat(utf8Bytes(data)));\n  const innerBytes = [];\n  for (let i = 0; i < innerHex.length; i += 2) innerBytes.push(parseInt(innerHex.substr(i, 2), 16));\n  return sha256Bytes(outer.concat(innerBytes));\n};\n\n// 提取 URL 路径（与原版 q70l0 行为一致）\nconst urlPath = (u) => {\n  let n = String(u);\n  const i = n.indexOf('://');\n  if (i !== -1) n = n.slice(i + 3);\n  const s = n.indexOf('/');\n  if (s === -1) return '/';\n  let p = n.slice(s);\n  const h = p.indexOf('#');\n  if (h !== -1) p = p.slice(0, h);\n  const q = p.indexOf('?');\n  if (q !== -1) p = p.slice(0, q);\n  return p || '/';\n};\n\n// ---------------- HTTP 封装 ----------------\n//\n// 各宿主对 response 的解析方式不一致：\n//   洛雪桌面端会尝试 JSON.parse 后把对象交给回调；安妮播放器（AnhePlayer）\n//   的 Rust 端固定返回 resp.text()，即原始字符串。\n// 因此这里统一收成「文本」，由调用方自己解析，避免对象被 JSON.parse 抛错。\n\nconst toText = (value) => {\n  if (value == null) return '';\n  if (typeof value === 'string') return value;\n  if (typeof value === 'object') {\n    try {\n      return JSON.stringify(value);\n    } catch (e) {\n      return '';\n    }\n  }\n  return String(value);\n};\n\n// 统一解析：字符串走 JSON.parse，对象原样返回；失败给出可读原因\nconst parseJson = (raw, label) => {\n  if (raw && typeof raw === 'object') return raw;\n  const text = toText(raw);\n  try {\n    return JSON.parse(text);\n  } catch (e) {\n    throw new Error(label + '响应不是合法 JSON: ' + text.slice(0, 120));\n  }\n};\n\nconst httpRequest = (url, options) =>\n  new Promise((resolve, reject) => {\n    // HTTP 方法必须大写：AnhePlayer 的 Rust 端会把小写方法当作扩展方法原样发送，\n    // 酷我服务器对「get」直接返回 400（实测小写 400 / 大写 200）。\n    const opts = Object.assign({}, options);\n    if (opts.method) opts.method = String(opts.method).toUpperCase();\n    request(url, opts, (err, resp, body) => {\n      if (err) {\n        reject(err);\n        return;\n      }\n      const payload = body !== undefined && body !== null ? body : resp && resp.body;\n      const status = resp && (resp.statusCode || resp.status);\n      // 空响应视为失败，避免下游拿到 '' 后 JSON.parse 报错\n      if (payload == null || payload === '') {\n        reject(new Error('empty response' + (status ? ' (HTTP ' + status + ')' : '')));\n        return;\n      }\n      resolve(toText(payload));\n    });\n  });\n\n// ---------------- 海棠网关 ----------------\n\nconst deviceId = (() => {\n  try {\n    return 'qingmusic-android-' + randomHex(32);\n  } catch (e) {\n    return 'qingmusic-android-' + Date.now().toString(16);\n  }\n})();\n\nlet ticketCache = { ticket: '', expiresAt: 0 };\n\nconst gwHeaders = (method, url, bodyStr) => {\n  const ts = String(Date.now());\n  const nonce = randomHex(32);\n  const canonical = [\n    GW.appId, ts, nonce, String(method || 'GET').toUpperCase(),\n    urlPath(url), sha256Hex(bodyStr == null ? '' : bodyStr),\n  ].join('\\n');\n  return {\n    'X-Request-Id': 'qm-' + Date.now().toString(36) + '-' + randomHex(10),\n    'X-Qing-App-Id': GW.appId,\n    'X-Qing-App-Version': GW.appVersion,\n    'X-Qing-Device-Id': deviceId,\n    'X-Qing-Ts': ts,\n    'X-Qing-Nonce': nonce,\n    'X-Qing-Sign': hmac(GW.key, canonical),\n    'Content-Type': 'application/json',\n    Accept: 'application/json',\n    'User-Agent': 'lx-music-' + (env || 'desktop') + '/' + (version || '2.0.0'),\n  };\n};\n\n// 票据请求合并：并发调用时只领一次，避免重复打网关\nlet ticketPending = null;\n\nconst getTicket = async () => {\n  const now = Date.now();\n  if (ticketCache.ticket && now < ticketCache.expiresAt) return ticketCache.ticket;\n  if (ticketPending) return ticketPending;\n\n  ticketPending = (async () => {\n    const body = { deviceId, appVersion: GW.appVersion, platform: 'android' };\n    const data = JSON.stringify(body);\n    const url = GW.base + GW.ticketPath;\n    const headers = gwHeaders('POST', url, data);\n    // 5s 足够，且给后续取链留出预算（宿主检测总预算 30s）\n    const respBody = await httpRequest(url, { method: 'POST', headers, body: data, timeout: 5000 });\n    const dataObj = parseJson(respBody, '网关票据');\n    if (!dataObj || !dataObj.ticket) {\n      throw new Error('领取网关票据失败: ' + ((dataObj && (dataObj.message || dataObj.code)) || 'empty'));\n    }\n    const ttl = Number(dataObj.expiresAt);\n    ticketCache = {\n      ticket: dataObj.ticket,\n      expiresAt: Number.isFinite(ttl) && ttl > 0\n        ? Math.max(ttl - 1800000, now + 1800000)\n        : now + 1800000,\n    };\n    return ticketCache.ticket;\n  })();\n\n  try {\n    return await ticketPending;\n  } finally {\n    ticketPending = null;\n  }\n};\n\nconst sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));\n\n// 网关偶发限流/上游抖动时退避重试。\n// AnhePlayer「检测音源可用性」单次总预算 30s（含搜索与拉流校验），\n// 因此这里控制在 3 次尝试、最坏约 8+4+4+0.3+0.6 ≈ 17s。\n//\n// 注意重试只对「网络异常 / 上游抖动 / 限流」有意义：\n// 像「播放地址解析失败」（歌曲 id 不对或无版权）这类业务错误，重试多少次\n// 结果都一样，只会把 13 秒的等待白白耗在用户身上，所以直接抛出。\nconst gwResolve = async (source, rid, level, options) => {\n  const url = GW.base + GW.resolvePath;\n  const fast = !!(options && options.fast); // 兜底 id 用：只打一枪，不重试\n  const run = async (lv, timeoutMs) => {\n    const body = { source, rid: String(rid), level: lv || level };\n    const data = JSON.stringify(body);\n    const headers = gwHeaders('POST', url, data);\n    headers.Authorization = 'Bearer ' + (await getTicket());\n    const respBody = await httpRequest(url, { method: 'POST', headers, body: data, timeout: timeoutMs });\n    return parseJson(respBody, '网关取链');\n  };\n\n  const usable = (r) => r && r.code === 0 && r.data && r.data.url && !r.data.need_decrypt;\n  const isTicketError = (r) => /ticket/i.test(String((r && (r.reason || r.message)) || ''));\n  // 仅这些情况值得重试：网络层异常、限流、上游 5xx\n  const isTransient = (r) => {\n    const msg = String((r && (r.message || r.reason)) || '');\n    return /(timeout|timed out|busy|限流|频繁|too many|rate.?limit|系统繁忙|server error|bad gateway|unavailable|50[234])/i.test(msg);\n  };\n\n  const attempt = async (lv, timeoutMs) => ({ r: await run(lv, timeoutMs).catch((e) => ({ __error: e })), lv });\n  const unwrap = (x) => (x.r && x.r.__error ? { r: null, e: x.r.__error } : { r: x.r, e: null });\n\n  let lastResult = null;\n  let lastError = null;\n  const fire = async (lv, timeoutMs) => {\n    const { r, e } = unwrap(await attempt(lv, timeoutMs));\n    if (r) lastResult = r; else lastError = e;\n    return r;\n  };\n  const fail = () => {\n    const detail = (lastResult && (lastResult.message || lastResult.reason || lastResult.code)) ||\n      (lastError && lastError.message) || '获取音乐链接失败';\n    return new Error(String(detail));\n  };\n\n  // fast 模式：单次尝试（用于换了 id 形态再碰一次运气的场景）\n  if (fast) {\n    const r = await fire(level, 4000);\n    if (usable(r)) return r.data.url;\n    throw fail();\n  }\n\n  // 第 1 次：正常取链；票据类错误清缓存后立即重试一次\n  let result = await fire(level, 8000);\n  if (result && result.code !== 0 && isTicketError(result)) {\n    ticketCache = { ticket: '', expiresAt: 0 };\n    result = await fire(level, 8000);\n  }\n  if (usable(result)) return result.data.url;\n\n  // need_decrypt：V7 原版处理方式是降级到 lossless 再取一次\n  if (result && result.data && result.data.need_decrypt) {\n    await sleep(600);\n    result = await fire('lossless', 4000);\n    if (usable(result)) return result.data.url;\n  }\n\n  // 网络异常 / 限流：短退避重试一次\n  if (!result || isTransient(result)) {\n    await sleep(300);\n    result = await fire(level, 4000);\n    if (usable(result)) return result.data.url;\n  }\n\n  throw fail();\n};\n\n// ---------------- 酷我直连 ----------------\n\nconst kwUrl = async (rid, type) => {\n  const br = KW_BR[type];\n  if (!br) throw new Error('不支持的音质: ' + type);\n  const source = 'kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk';\n  const url =\n    'http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=' + encodeURIComponent(source) +\n    '&type=convert_url_with_sign&rid=' + encodeURIComponent(rid) + '&br=' + br;\n\n  const fetchOnce = async (timeoutMs) => {\n    const data = await httpRequest(url, {\n      method: 'GET',\n      timeout: timeoutMs,\n      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36' },\n    });\n    return parseJson(data, '酷我取链');\n  };\n\n  // 酷我偶发超时/连接抖动，做一次短退避重试（总额控制在宿主预算内）\n  let dataObj = await fetchOnce(8000).catch((e) => ({ __error: e }));\n  if (dataObj && dataObj.__error) {\n    await new Promise((r) => setTimeout(r, 300));\n    dataObj = await fetchOnce(6000).catch((e) => ({ __error: e }));\n    if (dataObj && dataObj.__error) throw dataObj.__error;\n  }\n\n  if (!dataObj || dataObj.code !== 200 || !dataObj.data || !dataObj.data.url) {\n    throw new Error((dataObj && dataObj.msg) || '获取失败 (code: ' + (dataObj && dataObj.code) + ')');\n  }\n  return dataObj.data.url;\n};\n\n// ---------------- 业务分派 ----------------\n//\n// 歌曲 ID 的来源在不同宿主下不一样：\n//   - 洛雪桌面端：ID 在 musicInfo.meta 下，且带 strMediaMid\n//   - AnhePlayer：字段平铺在 musicInfo 顶层（含 raw 展开），并把 id 兜底填入\n//     hash / songmid；QQ 源只保证 songmid，没有 strMediaMid\n// 因此这里按「顶层字段 → meta → id 兜底」的顺序取，兼容两边。\n\nconst metaOf = (info) => (info && info.meta) || {};\n\n// 依次尝试多个字段，返回第一个非空值\nconst pick = (...values) => {\n  for (let i = 0; i < values.length; i++) {\n    const v = values[i];\n    if (v !== undefined && v !== null && v !== '') return v;\n  }\n  return '';\n};\n\nconst getMusicUrl = async (source, musicInfo, type) => {\n  if (!musicInfo) throw new Error('缺少歌曲信息');\n  const meta = metaOf(musicInfo);\n  const baseId = pick(musicInfo.id);\n\n  if (source === 'kw') {\n    const rid = pick(musicInfo.songmid, meta.songId, musicInfo.rid, musicInfo.hash, baseId);\n    if (!rid) throw new Error('缺少歌曲ID');\n    return kwUrl(rid, type);\n  }\n  if (source === 'kg') {\n    const hash = pick(musicInfo.hash, meta.hash, musicInfo.songmid, baseId);\n    if (!hash) throw new Error('无法找到歌曲标识符');\n    return gwResolve('kg', hash, GW_LEVEL.kg[type] || 'lossless');\n  }\n  if (source === 'tx') {\n    // 【QQ 音乐修复】原来的写法是「优先 strMediaMid」，这是 QQ 取链失败的根因。\n    //\n    // strMediaMid 是媒体文件 id（网关内部用它拼 M500/F000 文件名），而海棠网关\n    // /music/resolve-url 的 rid 参数只接受 songmid —— 网关会自己拿 songmid 去\n    // 反查 media_mid。把 strMediaMid 当 rid 传进去，网关反查不到歌曲，只能返回\n    // 「播放地址解析失败」（实测还要空转重试 13 秒）。\n    //\n    // 实测（周杰伦《发如雪》）：\n    //   rid = 0027oMO61wWi55 (songmid)     -> 128k/320k/flac 全部 1s 内返回\n    //   rid = 002A6j2q1tdUUP (strMediaMid) -> 13.6s 后「播放地址解析失败」\n    //\n    // 所以改为 songmid 优先，strMediaMid 仅作为兜底（部分宿主/旧版本可能只给后者），\n    // 且兜底用 fast 模式，失败也只花一次请求，不会拖满宿主超时预算。\n    const songMid = pick(musicInfo.songmid, meta.songmid);\n    const mediaMid = pick(musicInfo.strMediaMid, meta.strMediaMid);\n    // songmid / media_mid 都是 14 位 base62；数字 id（如 718475）不是 mid，别拿去撞\n    const isMidLike = (v) =>\n      typeof v === 'string' && v.length >= 11 && v.length <= 20 && /^[0-9A-Za-z]+$/.test(v);\n\n    const candidates = [];\n    if (isMidLike(songMid)) candidates.push(songMid);\n    if (isMidLike(mediaMid) && mediaMid !== songMid) candidates.push(mediaMid);\n    if (!candidates.length) throw new Error('缺少 QQ音乐 songmid');\n\n    const level = GW_LEVEL.tx[type] || 'lossless';\n    let lastError = null;\n    for (let i = 0; i < candidates.length; i++) {\n      try {\n        return await gwResolve('tx', candidates[i], level, i > 0 ? { fast: true } : null);\n      } catch (e) {\n        lastError = e;\n      }\n    }\n    throw lastError || new Error('获取 QQ音乐链接失败');\n  }\n  if (source === 'wy') {\n    const id = pick(musicInfo.songmid, meta.songId, baseId);\n    if (!id) throw new Error('缺少歌曲ID');\n    return gwResolve('wy', id, GW_LEVEL.wy[type] || 'lossless');\n  }\n  throw new Error('不支持的音源: ' + source);\n};\n\n// ---------------- 洛雪事件注册 ----------------\n\non(EVENT_NAMES.request, ({ source, action, info }) => {\n  if (action !== 'musicUrl') return Promise.reject(new Error('不支持的操作'));\n  return getMusicUrl(source, info.musicInfo, info.type)\n    .then((url) => {\n      console.log('[安妮独家音源 v7 洛雪版] ' + source + ' ' + info.type + ' 取链成功');\n      return url;\n    })\n    .catch((err) => {\n      console.log('[安妮独家音源 v7 洛雪版] ' + source + ' ' + info.type + ' 取链失败: ' + err.message);\n      return Promise.reject(err);\n    });\n});\n\nsend(EVENT_NAMES.inited, {\n  openDevTools: false,\n  sources: {\n    kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },\n    kg: { name: '酷狗音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },\n    tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },\n    wy: { name: '网易云音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },\n  },\n});" },
    { id: "yuzhou", label: "宇宙", src: "/*!\n * @name 宇宙音源\n * @author Toskysun\n * @description 超级无敌究极至尊拼好源！交流群：1064805856。\n * @version 1.0.3\n */\n;(function () {\n  'use strict'\n  const { EVENT_NAMES, on, send, request, utils } = globalThis.lx\n  const enc = encodeURIComponent\n  const names = { tx: 'QQ音乐', wy: '网易云音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐', qs: '汽水音乐' }\n  const qqLevels = { '128k': 6, '320k': 8, flac: 10, flac24bit: 10, hires: 14, atmos: 13, atmos_plus: 16, master: 14 }\n  const rates = { '128k': 128, '320k': 320, flac: 740 }\n  const cache = new Map()\n  const pending = new Map()\n  const cooldown = new Map()\n\n  function get(url, headers = {}) {\n    const timeout = url.startsWith(xhBase) ? 8500 : /vkeys\\.cn|haitangw\\./.test(url) ? 6000 : 4000\n    return new Promise((resolve, reject) => {\n      let cancel\n      const timer = setTimeout(() => {\n        reject(Error('请求超时'))\n        if (typeof cancel === 'function') cancel()\n      }, timeout)\n      try {\n        cancel = request(url, { method: 'GET', headers, timeout }, (err, response, body) => {\n          clearTimeout(timer)\n          if (err || response?.statusCode >= 400) {\n            if (url.startsWith(xhBase) && [401, 403].includes(response?.statusCode)) cache.delete('xh-session')\n            return reject(Error('接口不可用'))\n          }\n          let data = response?.body ?? body\n          if (typeof data === 'string') {\n            try { data = JSON.parse(data) } catch {}\n          }\n          resolve(data)\n        })\n      } catch (err) {\n        clearTimeout(timer)\n        reject(err)\n      }\n    })\n  }\n\n  function audioResult(root, url) {\n    const data = root?.data\n    const parts = [data?.data, data, root, data?.extra, root?.extra].filter(Boolean)\n    url = url || parts.find(x => typeof x.url === 'string')?.url\n    const param = name => {\n      const match = typeof url === 'string' && url.match(new RegExp('[?&]' + name + '=([^&#]+)', 'i'))\n      if (!match) return ''\n      try { return decodeURIComponent(match[1]) } catch { return '' }\n    }\n    const ekey = parts.map(x => x.ekey || x.eKey).find(x => typeof x === 'string' && x.trim()) || param('ekey')\n    const format = parts.find(x => typeof x.format === 'string' && x.format)?.format || param('format')\n    const protectedStream = parts.some(x => [1, '1', true, 'true'].includes(x.encrypted))\n    return { url, ekey, format, protectedStream }\n  }\n\n  function validate(value, q) {\n    const { url, ekey, format, protectedStream } = typeof value === 'string' ? audioResult(null, value) : value\n    if (typeof url !== 'string' || url.length > 2048 || !/^https?:\\/\\/[^\\s/?#]+\\/[^\\s]+$/i.test(url)) throw Error('无播放地址')\n    const ext = url.split(/[?#]/)[0].match(/\\.([\\w]+)$/)?.[1]?.toLowerCase() || ''\n    const declared = String(format || '').toLowerCase().replace(/^\\./, '')\n    const encrypted = [ext, declared].find(f => /^(mflac0?|mgg[01]?|mmp[34]|qmc(flac|ogg|[023]))$/.test(f))\n    if (/^(jpg|jpeg|png|webp|gif|html?|json|lrc)$/.test(ext)) throw Error('非音频')\n    if (!q.endsWith('k') && [ext, declared].some(f => /^(mp3|aac|m4a|ogg|mgg[01]?|mmp[34]|qmcogg|wma|opus|mp4)$/.test(f))) throw Error('音质不符')\n    const key = typeof ekey === 'string' ? ekey.trim() : ''\n    if ((encrypted || protectedStream) && key.length < 32) throw Error('加密音频缺少有效 ekey')\n    if (key.length >= 32) return { url, ekey: key, format: encrypted || declared || ext, quality: q }\n    return url\n  }\n\n  function cached(key, load) {\n    const hit = cache.get(key)\n    if (hit && hit.until > Date.now()) return hit.url\n    if (!pending.has(key)) {\n      const result = load().then(url => {\n        if (cache.size >= 160) cache.delete(cache.keys().next().value)\n        cache.set(key, { url, until: Date.now() + 120000 })\n        return url\n      }).finally(() => pending.delete(key))\n      pending.set(key, result)\n    }\n    return pending.get(key)\n  }\n\n  function qq(id, q, level = qqLevels[q]) {\n    return cached(JSON.stringify(['vkeys', id, level]), async () => {\n      const item = await qqUrl(id, q, level)\n      validate(item, q)\n      return item\n    })\n  }\n\n  async function qqUrl(id, q, level) {\n    const result = await get('https://api.vkeys.cn/music/tencent/song/link?mid=' + id + '&quality=' + level)\n    const data = result.data\n    if (data?.songMID && enc(data.songMID) !== id) throw Error('歌曲不符')\n    const kbps = parseInt(data?.kbps, 10)\n    if (kbps && kbps < (q === '128k' ? 110 : q === '320k' ? 270 : 330)) throw Error('码率偏低')\n    return audioResult(result, data?.url || data?.link)\n  }\n\n  function normalize(value) {\n    return String(value || '').replace(/&amp;/g, '&').replace(/\\s+/g, '').toLowerCase()\n  }\n\n  function matches(m, name, singer, seconds) {\n    const duration = /^\\d+:\\d+$/.test(m.interval) ? m.interval.split(':').reduce((a,b) => a * 60 + Number(b), 0) : 0\n    return normalize(name) === normalize(m.name) && normalize(singer) === normalize(m.singer) &&\n      (!duration || !seconds || Math.abs(duration - seconds) <= 5)\n  }\n\n  async function matchNetease(m) {\n    const query = '?type=1&limit=20&s=' + enc(m.name + ' ' + m.singer)\n    for (const path of ['get', 'get/web']) {\n      try {\n        const data = await get('https://music.163.com/api/search/' + path + query)\n        const hit = data.result.songs.find(x => matches(m, x.name, x.artists.map(a => a.name).join('、'), x.duration / 1000))\n        if (hit?.id) return enc(hit.id)\n      } catch {}\n    }\n    throw Error('网易云无匹配版本')\n  }\n\n  async function miguInfo(m) {\n    const id = m.copyrightId\n    if (!id || (m.name && m.singer)) return m\n    const data = await get('https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceType=2&copyrightId=' + enc(id))\n    const song = data.resource?.find(x => String(x.copyrightId) === String(id))\n    if (!song?.songName || !song.singer) throw Error('咪咕歌曲信息不完整')\n    if ((m.name && normalize(m.name) !== normalize(song.songName)) ||\n        (m.singer && normalize(m.singer) !== normalize(song.singer))) throw Error('咪咕歌曲信息不符')\n    return { ...m, name: song.songName, singer: song.singer }\n  }\n\n  async function matchKugou(m, q) {\n    const data = await get('https://songsearch.kugou.com/song_search_v2?page=1&pagesize=20&keyword=' + enc(m.name + ' ' + m.singer))\n    const hit = data.data.lists.find(x => matches(m, x.SongName, x.SingerName, x.Duration))\n    const field = { '128k': 'FileHash', '320k': 'HQFileHash', flac: 'SQFileHash' }[q]\n    if (!hit?.[field] || (m.hash && normalize(m.hash) !== normalize(hit.FileHash))) throw Error('酷狗无匹配版本')\n    return kugou({ _types: { [q]: { hash: hit[field] } } }, q)\n  }\n\n  async function matchQQ(m) {\n    if (!m.name || !m.singer) throw Error('缺少匹配信息')\n    const data = await get('https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&p=1&n=10&w=' + enc(m.name + ' ' + m.singer))\n    const hit = data.data.song.list.find(x => matches(m, x.songname, x.singer.map(a => a.name).join('、'), x.interval))\n    if (!hit?.songmid) throw Error('未找到同一版本')\n    return enc(hit.songmid)\n  }\n\n  async function luna(id, q, endpoint) {\n    const data = await get('https://beta-luna.douyin.com/luna/h5/' + endpoint + '?track_id=' + id + '&device_platform=web')\n    const player = (data.seo_track || data).track_player\n    const raw = player.video_model || player.videoModel\n    const model = typeof raw === 'string' ? JSON.parse(raw) : raw\n    const quality = q === '320k' ? 'highest' : 'higher'\n    const item = model.video_list.find(x => x.video_meta?.quality === quality)\n    return item?.main_url || item?.backup_url\n  }\n\n  async function kugou(m, q) {\n    const hash = m._types?.[q]?.hash || (q === '128k' ? m.hash : null)\n    if (!hash) throw Error('缺少对应音质哈希')\n    const key = utils.crypto.md5(hash + 'kgcloudv2')\n    const data = await get('https://trackercdn.kugou.com/i/v2/?cdnBackup=1&behavior=download&pid=1&cmd=21&appid=1001&hash=' + enc(hash) + '&key=' + enc(key))\n    const urls = data.mp3Url || data.url || data.data?.url\n    return audioResult(data, Array.isArray(urls) ? urls[0] : urls)\n  }\n\n  const xhBase = 'https://yy.kxwa.top/lx/api/'\n  const xhHeaders = { 'User-Agent': 'lx-music', 'X-Client': 'LX-Music-Mobile' }\n  const device = 'lx-online-' + Math.random().toString(36).slice(2, 12)\n\n  async function xinghai(source, m, q) {\n    const songmid = m.songmid || m.id || m.hash\n    const params = source === 'kg'\n      ? { source, quality: q, songmid, albumId: m.albumId || '', mainHash: m.hash || '' }\n      : { source, name: m.name || '', singer: m.singer || '', songmid, interval: m.interval || '', albumName: m.albumName || '', quality: q }\n    const hash = m._types?.[q]?.hash\n    if (source === 'kg' && hash) params.hash = hash\n    const query = Object.keys(params).map(k => k + '=' + enc(params[k])).join('&')\n    const token = await cached('xh-session', async () => {\n      const ticket = await get(xhBase + 'token.php?device_id=' + device, xhHeaders)\n      if (!ticket?.data?.token) throw Error('会话不可用')\n      return ticket.data.token\n    })\n    return cached('xh:' + query, async () => {\n      const result = await get(xhBase + '?' + query, { ...xhHeaders, 'X-Token': token })\n      if (result.code === 401 || result.code === 403) cache.delete('xh-session')\n      if (result.code !== 200 || (result.quality && result.quality !== q) || (source === 'kw' && q === 'hires' && result.quality !== q)) throw Error('未取得指定音质')\n      const item = audioResult(result)\n      if (source === 'kw' && !item.ekey && item.url?.startsWith(xhBase + 'kwplay.php?') &&\n          (result.encrypted || item.format === 'mflac')) {\n        const header = await get(item.url, { Range: 'bytes=0-3' })\n        const magic = typeof header === 'string' ? header.slice(0, 4)\n          : String.fromCharCode(...new Uint8Array(header).slice(0, 4))\n        if (magic !== 'fLaC') throw Error('无法确认代理音频格式')\n        item.format = 'flac'\n        item.protectedStream = false\n      }\n      validate(item, q)\n      return item\n    })\n  }\n\n  async function originalTrack(id) {\n    const page = await get('https://beta-luna.douyin.com/luna/h5/seo_track?track_id=' + id + '&device_platform=web')\n    const vid = page.seo_track?.track?.vid\n    if (!vid) throw Error('没有汽水资源编号')\n    const ticket = await get('https://api-vehicle.volcengine.com/v1/video/url?video_id=' + enc(vid) + '&codec_type=6&format_type=0',\n      { 'User-Agent': 'okhttp/3.12.13', Accept: 'application/json' })\n    const data = ticket.data\n    const model = typeof data.video_model === 'string' ? JSON.parse(data.video_model) : data.video_model\n    const tracks = Object.values(model.video_list || {})\n    const urls = Object.values(data.video_list || {})\n    const index = tracks.findIndex(x => x.quality === 'original' && x.vtype === 'wav' && (!x.encryption_method || x.encryption_method === 'none'))\n    if (index < 0 || tracks.length !== urls.length) throw Error('没有原始 WAV')\n    return urls[index]?.main_url || urls[index]?.backup_url\n  }\n\n  async function miguNative(m, q) {\n    const song = m.songmid || m.songId\n    const tone = { '128k': 'PQ', '320k': 'HQ', flac: 'SQ' }[q]\n    const result = await get('https://app.c.nf.migu.cn/MIGUM2.0/strategy/listen-url/v2.4?netType=01&resourceType=2&songId=' + enc(song) + '&toneFlag=' + tone,\n      { 'User-Agent': 'okhttp/3.12.12', channel: '014000D' })\n    if (result.data?.audioFormatType !== tone) throw Error('咪咕未返回指定档位')\n    return audioResult(result)\n  }\n\n  const netease = {\n    official: async (id, q) => {\n      const result = await get('https://music.163.com/api/song/enhance/player/url?ids=%5B' + id + '%5D&br=' + rates[q] * 1000)\n      const row = result.data[0]\n      if (row.freeTrialInfo || row.br < rates[q] * 1000) throw Error('试听或降档')\n      return audioResult(result, row.url)\n    },\n    bai: async (id, q) => audioResult(await get('http://106.55.0.102/baimusic/musicurl.php?source=wy&musicId=' + id + '&quality=' + q)),\n    gd: async (id, q) => audioResult(await get('https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=' + id + '&br=' + rates[q])),\n    haitang: async id => audioResult(await get('https://musicapi.haitangw.net/music/wy_song_kw.php?id=' + id + '&level=lossless')),\n    bugpk: async id => audioResult(await get('https://api.bugpk.com/api/163_music?ids=' + id + '&level=standard&type=json')),\n    meting: (id, q) => 'https://api.qijieya.cn/meting/?server=netease&type=url&id=' + id + '&br=' + rates[q],\n    outer: id => 'https://music.163.com/song/media/outer/url?id=' + id + '.mp3'\n  }\n\n  const byQuality = {\n    '128k': ['official', 'gd', 'bai', 'bugpk', 'outer', 'meting'],\n    '320k': ['bai', 'official', 'gd', 'meting'],\n    flac: ['gd', 'bai', 'haitang']\n  }\n\n  function routes(source, m, q) {\n    const list = []\n    const add = (name, run) => list.push({ name, run })\n    const raw = m.songmid || m.trackId || m.songId || m.id\n    const id = enc(source === 'kw' ? String(raw || '').replace(/^MUSIC_/, '') : raw || '')\n    if (source === 'mg' && (m.songmid || m.songId)) add('miguNative', () => miguNative(m, q))\n    if (id && source === 'wy' && !rates[q]) {\n      const level = q === 'master' ? 'master' : 'atmos'\n      add('baiHD', () => netease.bai(id, level))\n      add('xinghai', () => xinghai(source, m, level))\n      return list\n    }\n    if (source === 'kg' && !rates[q]) {\n      const level = q === 'hires' || q === 'flac24bit' ? 'master' : q\n      if (m.hash) add('xinghai', () => xinghai(source, m, level))\n      return list\n    }\n    if (id && source === 'qs' && q === 'master') {\n      add('original', () => originalTrack(id))\n      return list\n    }\n    if (id && source === 'wy') {\n      for (const name of byQuality[q] || []) add(name, () => netease[name](id, q))\n    }\n    if (id && source === 'kw' && !rates[q]) {\n      add('xinghaiKw', () => xinghai('kw', { ...m, songmid: decodeURIComponent(id) }, q === 'flac24bit' ? 'hires' : q))\n      return list\n    }\n    if (id && source === 'kw') {\n      const br = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac' }[q]\n      const mobile = async url => {\n        const result = await get(url)\n        const data = result.data\n        if (data.rid && enc(String(data.rid).replace(/^MUSIC_/, '')) !== id) throw Error('歌曲不符')\n        if (!(Number(data.bitrate) >= (q === '128k' ? 120 : q === '320k' ? 280 : 400))) throw Error('码率偏低')\n        return audioResult(result)\n      }\n      add('jiakong', () => mobile('https://mobi.kuwo.cn/mobi.s?f=web&rid=' + id + '&br=' + br + '&source=jiakong&type=convert_url_with_sign&surl=1'))\n      add('kuwoMobile', () => mobile('https://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + id + '&br=' + br))\n      add('kuwo', () => mobile('http://mobi.kuwo.cn/mobi.s?f=web&user=0&source=__8_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + id + '&br=' + br))\n      if (q === 'flac') {\n        const lossless = async host => {\n          const result = await get('https://' + host + '/music/kw.php?type=json&id=' + id + '&level=lossless')\n          const data = result.data || result\n          if (data.rid && enc(String(data.rid).replace(/^MUSIC_/, '')) !== id) throw Error('歌曲不符')\n          const item = audioResult(result)\n          if (!item.ekey && !/\\.flac(?:[?#]|$)/i.test(item.url) && item.format !== 'flac') throw Error('未确认无损格式')\n          return item\n        }\n        add('haitangFlac', () => lossless('musicapi.haitangw.net'))\n        add('haitangMirrorFlac', () => lossless('music.haitangw.cc'))\n        add('xinghaiKw', () => xinghai('kw', { ...m, songmid: decodeURIComponent(id) }, q))\n      }\n      if (q === '128k') {\n        add('haitangMirror', async () => (await get('https://music.haitangw.cc/music/kw.php?type=json&id=' + id)).data.url)\n        add('nmobiBackup', () => mobile('http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + id + '&br=' + br))\n        add('kuwoAnti', async () => (await get('http://antiserver.kuwo.cn/anti.s?type=convert_url3&rid=MUSIC_' + id + '&format=mp3')).url)\n        if (m.name && m.singer) add('oiKuwo', async () => {\n          const query = enc(m.name + ' ' + m.singer)\n          const { data } = await get('https://oiapi.net/api/Kuwo?msg=' + query + '&n=1&br=7')\n          if (enc(String(data.rid).replace(/^MUSIC_/, '')) !== id || !matches(m, data.song, data.singer, Number(data.time))) throw Error('版本不符')\n          if (Number(data.bitrate) < 120) throw Error('码率偏低')\n          return data.url\n        })\n        add('haitangKw', async () => (await get('https://musicapi.haitangw.net/music/kw.php?type=json&id=' + id + '&level=standard')).data.url)\n      }\n    }\n    if (source === 'kg' && (m._types?.[q]?.hash || (q === '128k' && m.hash))) add('kugou', () => kugou(m, q))\n    if (source === 'qs' && id) {\n      for (const endpoint of ['track_v2', 'seo_track']) add(endpoint, () => luna(id, q, endpoint))\n      if (q === '128k') add('share', async () => {\n        const html = await get('https://music.douyin.com/qishui/share/track?track_id=' + id)\n        const raw = html.match(/_ROUTER_DATA\\s*=\\s*(\\{[\\s\\S]*?\\});/)\n        return JSON.parse(raw[1]).loaderData.track_page.audioWithLyricsOption.url\n      })\n    }\n    if (source === 'tx' && id) {\n      add('qq', () => qq(id, q))\n      if (q === '320k') add('qqOgg', () => qq(id, q, 9))\n    }\n    if (source !== 'tx' && source !== 'qs' && m.name && m.singer) {\n      let matched\n      const match = () => matched || (matched = matchQQ(m))\n      add('sameSong', async () => qq(await match(), q))\n      if (q === '320k') add('sameSongOgg', async () => qq(await match(), q, 9))\n    }\n    if (m.name && m.singer && rates[q] && source !== 'qs') {\n      if (source !== 'wy') {\n        let match\n        const wyId = () => match || (match = matchNetease(m))\n        for (const name of byQuality[q].slice(0, 2)) add('wy-' + name, async () => netease[name](await wyId(), q))\n      }\n      if (!m._types?.[q]?.hash && (source !== 'kg' || q !== '128k')) add('kgMatch', () => matchKugou(m, q))\n    }\n    return list\n  }\n\n  async function resolve(source, m, q) {\n    const key = source + ':' + q + ':'\n    const song = source === 'mg' ? await miguInfo(m) : m\n    const chain = routes(source, song, q)\n    const active = item => (cooldown.get(key + item.name) || 0) > Date.now()\n    chain.sort((a,b) => Number(active(a)) - Number(active(b)))\n    const deadline = Date.now() + 14000\n    for (const item of chain) {\n      if (Date.now() > deadline) break\n      try {\n        const url = validate(await item.run(), q)\n        cooldown.delete(key + item.name)\n        return url\n      } catch {\n        cooldown.set(key + item.name, Date.now() + 30000)\n      }\n    }\n    throw Error(names[source] + ' ' + q + ' 无可用链接')\n  }\n\n  const sources = {}\n  for (const source of Object.keys(names)) {\n    const qualitys = source === 'qs' ? ['128k', '320k', 'master']\n      : source === 'tx' ? Object.keys(qqLevels)\n      : source === 'kw' ? [...Object.keys(rates), 'flac24bit', 'hires']\n      : ['wy', 'kg'].includes(source) ? [...Object.keys(rates), 'flac24bit', 'hires', 'atmos', 'master']\n      : Object.keys(rates)\n    sources[source] = { name: names[source], type: 'music', actions: ['musicUrl'], qualitys }\n  }\n  on(EVENT_NAMES.request, async ({ source, action, info }) => {\n    const q = info?.type || '320k'\n    if (action !== 'musicUrl' || !sources[source]?.qualitys?.includes(q)) throw Error('不支持的请求')\n    const m = info.musicInfo || {}\n    const key = JSON.stringify([source,q,m.songmid,m.songId,m.id,m.hash,m.trackId,m.copyrightId,m.albumId,m.name,m.singer,m.interval,m._types?.[q]?.hash])\n    return cached(key, () => resolve(source, m, q))\n  })\n  send(EVENT_NAMES.inited, { status: true, sources })\n})()\n" },
    { id: "hyw", label: "HYW", src: "/**\n * @name HYWmusic_公益版\n * @version v1.3.2\n * @author Ryn\n * @description qq群：1094095648；965503129\n * 版本类型: 公益版脚本（免费使用）\n * @homepage https://github.com/Macrohard0001/HYWmusic_source\n * @license MIT\n * @updateUrl https://23.254.145.153/api/releases?script=HYWmusic_%E5%85%AC%E7%9B%8A%E7%89%88&scriptType=gongyi&releaseType=lx&version=v1.3.2\n *\n * 支持平台: kw、tx、kg、wy、mg、xm、ytb、bili、qs\n * 支持音质: 128k、320k、flac、flac24bit\n * 生成时间: 2026-12-10T12:16:51.769Z\n *\n * 协议参考：ikun-music-source.js + lxmusic.toside.cn/desktop/custom-source\n *   - MUSIC_QUALITY 每平台独立音质（收敛到规范标准集，高音质可直接请求由服务端解析）\n *   - actions 固定 ['musicUrl']（官方桌面/移动规范：非 local 源仅支持 musicUrl）\n *   - on handler 纯 Promise 风格：({action, source, info}) => Promise\n *   - inited 发送 status:true + sources\n *   - API_BASE 必须注入，禁止回退 localhost\n */\n\n'use strict'\n\nconst DEV_ENABLE = false\nconst UPDATE_ENABLE = true\n\nconst { EVENT_NAMES, request, on, send, env, version: LX_VERSION } = globalThis.lx\n\n// ====== 每平台独立音质（参考 ikun） ======\nconst MUSIC_QUALITY = JSON.parse('{\"kw\":[\"128k\",\"320k\",\"flac\",\"flac24bit\"],\"tx\":[\"128k\",\"320k\",\"flac\",\"flac24bit\"],\"kg\":[\"128k\",\"320k\",\"flac\",\"flac24bit\"],\"wy\":[\"128k\",\"320k\",\"flac\",\"flac24bit\"],\"mg\":[\"128k\",\"320k\",\"flac\",\"flac24bit\"],\"xm\":[\"128k\",\"320k\"],\"ytb\":[\"128k\",\"320k\"],\"bili\":[\"128k\",\"320k\"],\"qs\":[\"128k\",\"320k\",\"flac\"]}')\nconst MUSIC_SOURCE = Object.keys(MUSIC_QUALITY)\n\n// ====== 运行参数 ======\nconst API_BASE = 'https://23.254.145.153'\n// v1.8.0: 调度服务器白名单 —— API_SERVERS[0]=主调度(API_BASE)，其余为备用；主调度网络级失败自动切换\nconst API_SERVERS = JSON.parse('[\"https://23.254.145.153\",\"http://23.254.145.153\"]')\nconst CARD_KEY = '6C1F-53W0-GRKI-EVFG'\n\n// ====== 日志 ======\nconst log = {\n  info: (...args) => { try { console.log('[HYWmusic]', ...args) } catch(e) {} },\n  error: (...args) => { try { console.error('[HYWmusic ERROR]', ...args) } catch(e) {} },\n  warn: (...args) => { try { console.warn('[HYWmusic WARN]', ...args) } catch(e) {} },\n}\n\n// ====== API_BASE 检查：禁止回退 localhost ======\nif (!API_BASE || !/^https?:\\/\\//.test(API_BASE)) {\n  log.error('API_BASE 未配置或格式非法: \"' + API_BASE + '\"，所有请求都将失败')\n  log.error('请联系发行版管理员在创建发行版时设置 metadata.apiUrl')\n}\n\n// ====== HTTP 请求（严格对齐 ikun：仅 callback 风格 request） ======\nconst httpFetchOnce = (url, options = { method: 'GET' }) => {\n  return new Promise((resolve, reject) => {\n    if (!API_BASE || !/^https?:\\/\\//.test(API_BASE)) {\n      return reject(new Error('API_BASE 未配置或格式非法'))\n    }\n    const headers = {\n      ...(options.headers || {}),\n      'User-Agent': env ? `lx-music-${env}/${LX_VERSION}` : `lx-music-request/${LX_VERSION || '1.0.0'}`,\n    }\n    // Node http 拒绝非 Latin1 header 值：中文卡密直传会 ERR_INVALID_CHAR（请求未发出即失败）。\n    // v1.8.13: 非 ASCII 卡密以「utf8: 前缀 + encodeURIComponent」编码进头（服务端 decodeCardKeyHeader\n    // 解码），纯 ASCII 卡密原样附带；query 始终携带原始卡密（URL 解码天然支持任意字符）。\n    if (CARD_KEY) headers['X-Card-Key'] = /^[\\x20-\\x7E]*$/.test(CARD_KEY) ? CARD_KEY : 'utf8:' + encodeURIComponent(CARD_KEY)\n    const reqOptions = { ...options, headers }\n    if (!reqOptions.method) reqOptions.method = 'GET'\n    // 兼容 LX 沙箱 request 的两种 callback 签名：\n    //   2 参数: (err, resp)       — resp.body 包含响应体\n    //   3 参数: (err, resp, body) — body 是独立解析的响应体（needle 风格）\n    // 部分版本 resp.body 为 undefined，body 在第三个参数；两者都取以兜底\n    request(url, reqOptions, (err, resp, body) => {\n      if (err) return reject(err)\n      const respBody = (resp && resp.body !== undefined && resp.body !== null)\n        ? resp.body\n        : body\n      resolve({\n        statusCode: resp ? resp.statusCode : undefined,\n        headers: resp ? resp.headers : undefined,\n        body: respBody,\n      })\n    })\n  })\n}\n\n// ====== v1.8.0: 调度服务器故障切换 —— 仅网络级失败（请求未达/连接错误）切备用，业务错误不重试 ======\nlet _srvIdx = 0\nconst srvUrl = (u) => {\n  const cur = API_SERVERS[_srvIdx % API_SERVERS.length]\n  if (_srvIdx === 0 || !API_BASE || u.indexOf(API_BASE) !== 0) return u\n  return cur + u.slice(API_BASE.length)\n}\nconst httpFetch = (url, options) => {\n  if (!Array.isArray(API_SERVERS) || API_SERVERS.length <= 1) return httpFetchOnce(srvUrl(url), options)\n  return new Promise((resolve, reject) => {\n    let tried = 0\n    const attempt = () => {\n      httpFetchOnce(srvUrl(url), options).then((resp) => {\n        // v1.8.52: 业务级故障转移 —— 上游 5xx（节点本地资源缺失，如热票池无该歌曲）\n        // 时切换备用调度重试；4xx（鉴权/参数）不切，属客户端侧问题\n        const st = resp && resp.statusCode\n        if (st >= 500 && tried < API_SERVERS.length - 1) {\n          tried++\n          _srvIdx = (_srvIdx + 1) % API_SERVERS.length\n          log.warn('调度服务器返回 ' + st + '，切换到备用: ' + API_SERVERS[_srvIdx])\n          attempt()\n          return\n        }\n        resolve(resp)\n      }).catch((e) => {\n        tried++\n        if (tried >= API_SERVERS.length) { reject(e); return }\n        _srvIdx = (_srvIdx + 1) % API_SERVERS.length\n        log.warn('调度服务器网络失败，切换到备用: ' + API_SERVERS[_srvIdx])\n        attempt()\n      })\n    }\n    attempt()\n  })\n}\n\n// ====== 超时保护（保留但默认不使用，脚本内部调用） ======\n// const withTimeout = (promise, ms) => Promise.race([\n//   promise,\n//   new Promise((_, reject) => setTimeout(() => reject(new Error('请求超时(' + ms + 'ms)')), ms))\n// ])\n\n// ====== v1.7.38 内置直连接口（脚本内直连取链，成功后向服务端回报统计） ======\n// 与服务端内置接口同构：{name, platform, url(含{id}/{quality}占位), mode, field, weight, enabled}\n// 权重加权随机排序；全部直连失败自动回退服务端聚合链路（原流程语义不变）\nconst EMBED_APIS = JSON.parse('[]')\nconst SCRIPT_TAG = 'HYWmusic_公益版@v1.3.2'\n\nconst pickEmbedApis = (source) => {\n  if (!Array.isArray(EMBED_APIS) || EMBED_APIS.length === 0) return []\n  const pool = EMBED_APIS.filter((a) => a && a.enabled !== false && a.platform === source\n    && typeof a.url === 'string' && a.url.indexOf('http') === 0)\n  const wOf = (a) => { const n = Math.round(Number(a.weight)); return Number.isFinite(n) ? Math.min(999, Math.max(0, n)) : 100 }\n  const pos = pool.filter((a) => wOf(a) > 0).map((a) => ({ a, w: wOf(a) }))\n  const zero = pool.filter((a) => wOf(a) <= 0)\n  const out = []\n  while (pos.length > 0) {\n    const total = pos.reduce((s, x) => s + x.w, 0)\n    let r = Math.random() * total\n    let idx = pos.length - 1\n    for (let i = 0; i < pos.length; i++) { r -= pos[i].w; if (r <= 0) { idx = i; break } }\n    out.push(pos[idx].a)\n    pos.splice(idx, 1)\n  }\n  return out.concat(zero)\n}\n\nconst getEmbedField = (obj, path) => {\n  try {\n    return String(path || 'data.url').split('.').reduce((o, k) => (o == null ? o : o[k]), obj)\n  } catch (e) { return null }\n}\n\nconst tryEmbedApi = async (api, songId, quality, songName, singer) => {\n  // v1.7.45: 代码级接口 —— 管理员自定义 buildRequest/parseResponse 注入脚本客户端直连执行\n  if (api.mode === 'code' && api.code) {\n    let fnsC = null\n    try {\n      fnsC = new Function(api.code + '\\n;return { buildRequest: (typeof buildRequest === \"function\") ? buildRequest : null, parseResponse: (typeof parseResponse === \"function\") ? parseResponse : null }')()\n    } catch (e) { throw new Error('代码级接口加载失败: ' + ((e && e.message) || e)) }\n    if (!fnsC || !fnsC.buildRequest) throw new Error('代码级接口缺少 buildRequest')\n    const ctxC = { url: api.url || '', params: null, platform: api.platform, songId: String(songId || ''), quality: String(quality || ''), songName: String(songName || ''), singer: String(singer || ''), songname: String(songName || '') }\n    const reqC = fnsC.buildRequest(ctxC)\n    if (!reqC || !reqC.url || !/^https?:\\/\\//.test(String(reqC.url))) throw new Error('代码级接口未产出合法请求')\n    const respC = await httpFetch(String(reqC.url), { method: reqC.method || 'GET', headers: reqC.headers || {} })\n    let jsonC = null\n    try { jsonC = JSON.parse((respC && respC.body) || '{}') } catch (e) { jsonC = null }\n    if (fnsC.parseResponse) {\n      let outC = null\n      try { outC = fnsC.parseResponse({ json: jsonC, body: respC && respC.body, statusCode: respC ? Number(respC.statusCode) : 0, headers: respC && respC.headers }) } catch (e) { throw new Error('代码级接口解析失败: ' + ((e && e.message) || e)) }\n      const finalC = (outC && (outC.url || outC.musicUrl)) || (typeof outC === 'string' ? outC : '')\n      if (!finalC || !/^https?:\\/\\//.test(String(finalC))) throw new Error('代码级接口未解析出直链')\n      return String(finalC)\n    }\n    const stackC = [jsonC]\n    while (stackC.length) {\n      const curC = stackC.shift()\n      if (typeof curC === 'string' && /^https?:\\/\\//.test(curC)) return curC\n      if (curC && typeof curC === 'object') { for (const k in curC) stackC.push(curC[k]) }\n    }\n    throw new Error('代码级接口未找到直链')\n  }\n  // v1.7.38: 音质 token 映射（{q} 占位 + qualityMap；无映射时退回原音质值）\n  const qToken = (api.qualityMap && api.qualityMap[String(quality || '').toLowerCase()]) || String(quality || '')\n  const url = api.url\n    .replace('{id}', encodeURIComponent(String(songId || '')))\n    .replace('{quality}', encodeURIComponent(String(quality || '')))\n    .replace(/{q}/g, encodeURIComponent(qToken))\n  if (!/^https?:\\/\\//.test(url)) throw new Error('直连接口URL非法')\n  const resp = await httpFetch(url, { method: 'GET' })\n  if (api.mode === 'direct') {\n    // 响应即音频流/302：取最终跳转 URL（客户端未跟随 302 时回退请求 URL 本身）\n    const st = resp ? Number(resp.statusCode) : 0\n    if (st === 403 || st === 404 || st === 410 || st === 451) throw new Error('直连接口拒绝(' + st + ')')\n    const finalUrl = (resp && resp.url)\n      || (resp && resp.headers && (resp.headers.location || resp.headers.Location))\n      || url\n    if (!/^https?:\\/\\//.test(String(finalUrl))) throw new Error('直连接口未取得直链')\n    return String(finalUrl)\n  }\n  let body = resp && resp.body\n  if (typeof body === 'string') {\n    try { body = JSON.parse(body) } catch (e) { throw new Error('直连接口返回非 JSON') }\n  }\n  const out = getEmbedField(body, api.field)\n  if (!out || !/^https?:\\/\\//.test(String(out))) throw new Error('直连接口无直链')\n  return String(out)\n}\n\nconst reportEmbedStats = (source, apiName, quality, songId, ok, errMsg) => {\n  // v1.7.42 直连请求明细回报（用户指令：id,platform,quality,是否success 等）——\n  // 成功与失败均回报；异步信标不等待不阻塞，任何异常静默（统计通道不影响播放）\n  try {\n    const q = 'v=' + encodeURIComponent(SCRIPT_TAG)\n      + '&platform=' + encodeURIComponent(source)\n      + '&s=' + encodeURIComponent(String(apiName || '').slice(0, 60))\n      + '&q=' + encodeURIComponent(String(quality || '').slice(0, 20))\n      + '&id=' + encodeURIComponent(String(songId || '').slice(0, 80))\n      + '&ok=' + (ok === false ? '0' : '1')\n      + (errMsg ? '&err=' + encodeURIComponent(String(errMsg).slice(0, 120)) : '')\n    request(API_BASE + '/api/music/script-stats?' + q, { method: 'GET', timeout: 4000 }, () => {})\n  } catch (e) {}\n}\n\nconst tryEmbedApis = async (source, songId, quality, songName, singer) => {\n  const apis = pickEmbedApis(source)\n  for (const api of apis) {\n    try {\n      const out = await tryEmbedApi(api, songId, quality, songName, singer)\n      log.info('内置直连命中[' + (api.name || api.platform) + '] ' + source + ' ' + quality)\n      reportEmbedStats(source, api.name || api.platform, quality, songId, true)\n      return out\n    } catch (e) {\n      // v1.7.42 失败同样回报明细（ok=0 + 错误摘要），服务端标记「直连请求」计入日志\n      reportEmbedStats(source, api.name || api.platform, quality, songId, false, (e && e.message) || String(e || ''))\n    }\n  }\n  return null\n}\n\n// ====== musicInfo 字段收集：透传完整字段 ======\nconst collectMusicInfoParams = (musicInfo, platform) => {\n  if (!musicInfo) return {}\n  const params = {}\n  const songId = musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.hash\n    || musicInfo.rid || musicInfo.musicId || musicInfo.copyrightId || musicInfo.songid || ''\n  if (songId) params.songId = songId\n  if (musicInfo.songmid) params.songmid = musicInfo.songmid\n  if (musicInfo.hash) params.hash = musicInfo.hash\n\n  const fields = ['albumAudioId', 'strMediaMid', 'mediaMid', 'copyrightId', 'rid', 'musicId',\n    'albumId', 'albumName', 'albumMid', 'songname', 'songName', 'name', 'singer', 'singers', 'artist',\n    'interval', 'duration'] // v1.7.2: 时长透传 —— 服务端真实音质核验（码率估算）依赖 interval/duration\n  for (const f of fields) {\n    if (musicInfo[f] !== undefined && musicInfo[f] !== null && musicInfo[f] !== '') params[f] = musicInfo[f]\n    if (musicInfo.meta && musicInfo.meta[f] !== undefined && musicInfo.meta[f] !== null && musicInfo.meta[f] !== '') params[f] = musicInfo.meta[f]\n  }\n  params.platform = platform\n  params.source = platform  // 兼容 /api/music/info（仅读 source，不读 platform）\n  return params\n}\n\n// ====== 获取音乐 URL（GET + query 参数，服务端仅支持 GET） ======\nconst handleGetMusicUrl = async (source, musicInfo, quality) => {\n  // v1.7.38: 内置直连接口优先 —— 用户设备直连取链（区域锁类接口仅用户侧可达、\n  // 同时减轻服务端转发/等待压力），全部失败再走服务端聚合链路\n  const embedSongId = musicInfo\n    ? (musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.hash\n      || musicInfo.rid || musicInfo.copyrightId || musicInfo.songid || '')\n    : ''\n  if (embedSongId && EMBED_APIS.length > 0) {\n    // v1.7.45: 透传歌名/歌手 —— 代码级接口多为搜索模式（msg=songName），URL 行不受影响\n    const embedSingerRaw = musicInfo && musicInfo.singer\n    const embedUrl = await tryEmbedApis(source, embedSongId, quality,\n      String((musicInfo && (musicInfo.name || musicInfo.songname)) || ''),\n      Array.isArray(embedSingerRaw) ? embedSingerRaw.join(',') : String((embedSingerRaw || '')))\n    if (embedUrl) return embedUrl\n  }\n  const params = collectMusicInfoParams(musicInfo, source)\n  if (quality) params.quality = quality\n  if (CARD_KEY) params.key = CARD_KEY\n\n  const query = Object.entries(params)\n    .filter(([, v]) => v !== undefined && v !== null && v !== '')\n    .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))\n    .join('&')\n  const url = API_BASE + '/api/music/url' + (query ? '?' + query : '')\n\n  const resp = await httpFetch(url, { method: 'GET' })\n  let respBody = resp && resp.body\n  if (typeof respBody === 'string') {\n    try { respBody = JSON.parse(respBody) } catch (e) {\n      throw new Error('服务端返回非 JSON 数据')\n    }\n  }\n  if (!respBody || typeof respBody !== 'object') {\n    throw new Error('空响应')\n  }\n  switch (respBody.code) {\n    case 200:\n      return respBody.url || respBody.data || respBody\n    case 401:\n    case 403:\n      throw new Error(respBody.message || '鉴权失败')\n    case 429:\n      throw new Error('请求过速')\n    case 500:\n      throw new Error(respBody.message || '服务器错误')\n    default:\n      throw new Error(respBody.message || ('未知错误 code=' + respBody.code))\n  }\n}\n\n// ====== 获取歌词 ======\n// v1.8.12: 直链优先 —— 浏览器/客户端直连 GDStudio 歌词接口（不经本站服务器，减轻服务端压力），\n// 失败再走服务端 /api/music/info 聚合链路。官方客户端因 actions=['musicUrl'] 不调用本方法\n// （见 sources 构建），此处优化仅作用于声明了全 actions 的第三方分支客户端，零回归风险。\nconst GD_SOURCE_MAP = { wy: 'netease', tx: 'qqmusic', kw: 'kuwo', kg: 'kugou', mg: 'migu' }\nconst tryDirectLyric = async (source, musicInfo) => {\n  const songId = musicInfo ? (musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.rid || musicInfo.copyrightId || musicInfo.songid || '') : ''\n  const gd = GD_SOURCE_MAP[source]\n  if (!songId || !gd) return null\n  try {\n    const url = 'https://music-api.gdstudio.xyz/api.php?types=lyric&source=' + encodeURIComponent(gd) + '&id=' + encodeURIComponent(String(songId))\n    const resp = await httpFetch(url, { method: 'GET', timeout: 6000 })\n    let body = resp && resp.body\n    if (typeof body === 'string') { try { body = JSON.parse(body) } catch (e) { body = null } }\n    if (body && typeof body.lyric === 'string' && body.lyric.trim()) {\n      log.info('歌词直连命中[GD] ' + source)\n      return { lyric: body.lyric, tlyric: body.tlyric || null, rlyric: body.romalrc || body.rlyric || null, lxlyric: null }\n    }\n  } catch (e) { /* 直连失败静默，走服务端兜底 */ }\n  return null\n}\nconst handleGetLyric = async (source, musicInfo) => {\n  const direct = await tryDirectLyric(source, musicInfo)\n  if (direct) return direct\n  const params = collectMusicInfoParams(musicInfo, source)\n  params.action = 'lyric'\n  if (CARD_KEY) params.key = CARD_KEY\n  try {\n    const query = Object.entries(params)\n      .filter(([, v]) => v !== undefined && v !== null && v !== '')\n      .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))\n      .join('&')\n    const url = API_BASE + '/api/music/info' + (query ? '?' + query : '')\n    const resp = await httpFetch(url, { method: 'GET' })\n    let respBody = resp && resp.body\n    if (typeof respBody === 'string') {\n      try { respBody = JSON.parse(respBody) } catch (e) { respBody = null }\n    }\n    if (!respBody || respBody.code !== 200) return { lyric: '', tlyric: null, rlyric: null, lxlyric: null }\n    const data = respBody.data || respBody\n    return {\n      lyric: data.lyric || '',\n      tlyric: data.tlyric || null,\n      rlyric: data.rlyric || null,\n      lxlyric: data.lxlyric || null,\n    }\n  } catch (e) {\n    return { lyric: '', tlyric: null, rlyric: null, lxlyric: null }\n  }\n}\n\n// ====== 获取封面 ======\n// v1.8.12: 直链优先 —— 客户端直连 GDStudio 封面接口（types=pic），失败再走服务端聚合\nconst tryDirectPic = async (source, musicInfo) => {\n  const songId = musicInfo ? (musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.rid || musicInfo.copyrightId || musicInfo.songid || '') : ''\n  const gd = GD_SOURCE_MAP[source]\n  if (!songId || !gd) return ''\n  try {\n    const url = 'https://music-api.gdstudio.xyz/api.php?types=pic&source=' + encodeURIComponent(gd) + '&id=' + encodeURIComponent(String(songId)) + '&size=500'\n    const resp = await httpFetch(url, { method: 'GET', timeout: 6000 })\n    let body = resp && resp.body\n    if (typeof body === 'string') { try { body = JSON.parse(body) } catch (e) { body = null } }\n    const pic = body && (body.url || body.pic)\n    if (pic && /^https?:\\/\\//.test(String(pic))) {\n      log.info('封面直连命中[GD] ' + source)\n      return String(pic)\n    }\n  } catch (e) { /* 直连失败静默，走服务端兜底 */ }\n  return ''\n}\nconst handleGetPic = async (source, musicInfo) => {\n  const direct = await tryDirectPic(source, musicInfo)\n  if (direct) return direct\n  const params = collectMusicInfoParams(musicInfo, source)\n  params.action = 'pic'\n  if (CARD_KEY) params.key = CARD_KEY\n  try {\n    const query = Object.entries(params)\n      .filter(([, v]) => v !== undefined && v !== null && v !== '')\n      .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))\n      .join('&')\n    const url = API_BASE + '/api/music/info' + (query ? '?' + query : '')\n    const resp = await httpFetch(url, { method: 'GET' })\n    let respBody = resp && resp.body\n    if (typeof respBody === 'string') {\n      try { respBody = JSON.parse(respBody) } catch (e) { return '' }\n    }\n    if (!respBody || respBody.code !== 200) return ''\n    const data = respBody.data || respBody\n    return data.pic || data.url || ''\n  } catch (e) { return '' }\n}\n\n// ====== on request（严格对齐 ikun：纯 Promise 风格，无 withTimeout） ======\non(EVENT_NAMES.request, ({ action, source, info }) => {\n  switch (action) {\n    case 'musicUrl':\n      return handleGetMusicUrl(source, info.musicInfo, info.type)\n    case 'lyric':\n      return handleGetLyric(source, info.musicInfo)\n    case 'pic':\n      return handleGetPic(source, info.musicInfo)\n    default:\n      return Promise.reject('action not support: ' + action)\n  }\n})\n\n// ====== 构建 sources（每平台独立 qualitys，参考 ikun） ======\n// v1.5.16：actions 固定 ['musicUrl'] —— 官方桌面/移动规范均规定非 local 源仅支持\n// musicUrl；声明 lyric/pic 会被官方客户端过滤，且可能导致严格第三方客户端初始化失败。\nconst musicSources = {}\nMUSIC_SOURCE.forEach((item) => {\n  musicSources[item] = {\n    name: item,\n    type: 'music',\n    actions: ['musicUrl'],\n    qualitys: MUSIC_QUALITY[item],\n  }\n})\n\n// ====== 发送 inited（参考 ikun：status: true + openDevTools） ======\nsend(EVENT_NAMES.inited, {\n  status: true,\n  openDevTools: DEV_ENABLE,\n  sources: musicSources,\n})\n\n// ====== 更新检查（v1.3.5+：inited 后异步调用，发现新版本发 updateAlert） ======\nconst SCRIPT_VERSION = 'v1.3.2'\nconst UPDATE_URL = 'https://23.254.145.153/api/releases?script=HYWmusic_%E5%85%AC%E7%9B%8A%E7%89%88&scriptType=gongyi&releaseType=lx&version=' + SCRIPT_VERSION\n\nconst parseVer = (s) => {\n  const m = String(s || '').match(/\\d+(?:\\.\\d+)+/)\n  if (!m) return null\n  return m[0].split('.').map((n) => parseInt(n, 10))\n}\n\nconst cmpVer = (a, b) => {\n  const va = parseVer(a)\n  const vb = parseVer(b)\n  if (!va || !vb) return 0\n  const len = Math.max(va.length, vb.length)\n  for (let i = 0; i < len; i++) {\n    const x = va[i] || 0\n    const y = vb[i] || 0\n    if (x > y) return 1\n    if (x < y) return -1\n  }\n  return 0\n}\n\nconst checkUpdate = async () => {\n  try {\n    if (!UPDATE_ENABLE) return\n    log.info('检查更新: ' + UPDATE_URL)\n    // v1.4.14 修复：httpFetch resolve 的是 { statusCode, headers, body } 包装对象，\n    // 旧模板误将包装对象整体 JSON.parse（等价于 parse \"[object Object]\"），\n    // 必然抛 SyntaxError 静默 return —— 导致所有脚本更新检查永远失效、\n    // 用户端永远收不到新版本提示（旧脚本用户长期滞留旧版）。\n    const resp = await httpFetch(UPDATE_URL, { method: 'GET' })\n    if (!resp || resp.statusCode !== 200) return\n    let respBody = resp.body\n    if (typeof respBody === 'string') {\n      try { respBody = JSON.parse(respBody) } catch (e) { return }\n    }\n    if (!respBody || typeof respBody !== 'object') return\n    if (respBody.code !== 200 || !respBody.data || !respBody.data.version) return\n    const latestVersion = respBody.data.version\n    if (cmpVer(latestVersion, SCRIPT_VERSION) > 0) {\n      // 服务端返回相对路径，需补全为绝对 URL\n      const absUrl = respBody.data.url && String(respBody.data.url).indexOf('http') === 0\n        ? respBody.data.url\n        : API_BASE + (respBody.data.url || '')\n      log.info('发现新版本 ' + latestVersion + ' -> ' + absUrl)\n      send(EVENT_NAMES.updateAlert, {\n        log: respBody.data.updateLog || ('发现新版本 ' + latestVersion),\n        updateUrl: absUrl,\n      })\n    } else {\n      log.info('当前已是最新版本: ' + SCRIPT_VERSION)\n    }\n  } catch (e) {\n    log.warn('更新检查失败: ' + (e && e.message))\n  }\n}\n\n// 异步调用（不阻塞 inited；失败静默，不影响正常音源功能）\ncheckUpdate()\n" },
    { id: "shiguang", label: "拾光", src: "/**\n * @name 拾光音源\n * @description 聚合五平台与 MF 转 LX 上游的自定义音源（春·谷雨版）｜拾った光を、歌に還す。\n * @version 春·谷雨\n * @author 栀夏\n * @homepage https://github.com/Miao-moe/Lumen-Music-Source\n * @tx_cookie null\n * @wy_cookie null\n * @hyw_key null\n * @canxiang_token null\n * @wanfeng_key null\n * @yunmge_token null\n * @apizero_key null\n * @migu_wen_key null\n * @changelog\n *   - 春·谷雨 QQ 直链修复与多端插件（2026-12-20）：\n *     1) 新增「落月直链」QQ 后端（api.vkeys.cn/music/tencent/song/link），实测《晴天》\n *        VIP 四档均可播：128k 4,317,292 字节、320k 10,792,943 字节、FLAC 55,397,039 字节、\n *        AI00 母带 186,980,254 字节，Range 206 与文件头（ID3/fLaC）全部校验通过；\n *     2) 该接口会因账号风控返回 110001，按「目标档 → 邻近档」逐档重试，并丢弃 RS01/RS02\n *        试听片段；原 /v2/music/tencent/geturl 接口对 VIP 只回试听，降为兜底并保留过滤；\n *     3) 依据 copws/qq-music-api 与 cnblogs 抓包，新增免登录 vkey（req_1、guid、\n *        loginflag=1）变体，作为无 Cookie 时的官方兜底；\n *     4) 数字 songId 转换改用 c.y.qq.com 搜索接口，不再依赖时好时坏的 ws.suol.cc；\n *     5) 项目更名为拾光音源，作者栀夏；主脚本更名为 lumen.js（旧名 coconut.js 保留同步副本，\n *        老订阅仍可用）。新增 MusicFree 插件 lumen.mf.js 与澜音 v3 插件 lumen.ceru.js。\n *   - 春·清明 Walnut 移动端 QQ 播放适配（2026-12-05）：\n *     1) 根据 WalnutBai/lx-lxwalnut-music-mobile 源码，新增 master/atmos_plus/atmos/hires\n *        请求档识别并映射母带优先链；保留标准 LX flac24bit，未知档不再直接掉到 128k。\n *     2) 补齐 Z·QQ 数字 songId 搜索转换 songmid/strMediaMid，兼容 meta 嵌套、tx_ 前缀和\n *        strMediaMid 缺省；MF·Z 搜索与取链接口均改为 HTTPS。\n *     3) Walnut 主流程默认 8 秒超时，脚本总预算从 9.5 秒降到 7 秒，给桥接和播放器留出余量。\n *     4) 使用客户端同款 Android UA 验证免费/VIP/纯数字 ID：Range 206、文件签名正确、\n *        ffprobe 可解码且时长完整；master/atmos_plus/atmos/hires 与标准四档均通过。\n *   - 春·春分 全平台母带优先与 QQ VIP 修复（2026-12-05）：\n *     1) 最高档统一按 Master → Hi-Res/臻品 → Lossless 尝试；新增 Thomas 网易\n *        wy_song_kw 母带后端，《海阔天空》超清母带实测 181,756,578 字节；\n *        网易官方与酷我/酷狗 Thomas 均按 jymaster/hires/lossless 逐级尝试。\n *     2) QQ vkeys 前置，修正 128/320/SQ/最高档代码并统一 HTTPS；16 为 AI 人声消音，已移除。\n *        实测 VIP《一笑倾城》128k/320k/FLAC/臻品全景声四档均取得完整直链。\n *     3) QQ 官方登录请求从 @tx_cookie 提取 uin/loginType，避免 Cookie 与空 uin 不一致；\n *        母带/VIP 可用范围仍取决于上游歌曲和账号权限。\n *     4) 上游静默返回 M500/M800 等有损文件时，不再冒充母带或无损；脚本固定命名 coconut.js。\n *   - 春·惊蛰 MF 转 LX 与结构优化（2026-12-05）：\n *     1) 移植并实测五个 MF 上游：Z·QQ、Thomas·酷我/酷狗、咪咕 PC、温·咪咕；\n *        仅移植 getMediaSource 所需逻辑，不依赖 axios、不远程执行插件代码。\n *     2) 修复 QQ 官方文件名的 mediaMid 误用，修复酷狗 v5 key 签名参数；\n *        新增统一后端注册表，URL 缓存从 6 小时缩短至 15 分钟，避免签名过期。\n *     3) 增加完整降音质链、单后端硬超时与同请求故障路由跳过；内容缺失、\n *        未配置或无权限不再触发全局冷却，避免一首 VIP 歌曲拖垮整个后端。\n *     4) 全局过滤 QQ RS 试听片段；咪咕 PC 按 MF 原逻辑转换 PQ/HQ/SQ/ZQ24 路径。\n *   - 春·雨水 兜底链重写（2026-11-21）：\n *     1) 废除首两后端并发竞速（promiseAny），改为严格按实测可用性排序的顺序兜底——\n *        竞速会把最慢后端的超时叠加进每次取链，导致超过播放器取链窗口而「测试接口失败」；\n *     2) 实测可用后端前置（酷我手机版/官方、网易云官方 EAPI、gdstudio、ikun、酷狗v5签名），\n *        需要填 API/Token 的后端（@apizero_key/@yunmge_token/@hyw_key 等）统一放到队尾；\n *     3) 新增日志输出系统：时间戳+级别+平台标签，环形缓冲最近 300 条，控制台实时输出，\n *        在脚本控制台执行 __coconutLog.dump() 可导出全部日志；\n *     4) 新增失败冷却机制：某后端失败后 10 分钟内自动跳过（全部冷却时忽略冷却照常尝试），\n *        避免每次播放都重复撞死接口；\n *     5) 新增单次请求 9.5 秒时间预算，超预算立即返回已收集的错误摘要，不再无限拖长；\n *     6) 音质降级链简化为「请求音质 → 128k」两轮，减少无效重试；\n *     7) 实测下线后端清理：念心(nxinxz)系列 404、晚风(nonebot)路由 404、远梦(mmp)停服、\n *        长青海棠停止服务、星海(zddyr)失联、笒鬼鬼 Cloudflare 521、ygking/HelloWorld/apibyte 失联、\n *        旧版 FishAPI 签名接口无响应、酷我流媒体服务器音质参数已变更（直链无法校验，移除）；\n *     8) HYWmusic 内置卡密已失效（401 卡密不存在），改为 @hyw_key 用户填写；残像支持\n *        @canxiang_token 覆盖；云萌阁内置 token 实测仍有效；\n *     9) 来源顺序调整为 网易、酷我、QQ、酷狗、咪咕（可用源优先显示）。\n *   - 春·立春 椰子音源首版（由 新星澜音乐源 v0.0.14 改版而来，原项目 Miao-moe/Stellarwave-Music-Source，\n *     原作者 曦&無名&云汀（Miao-moe）；版本号采用「季·节气」制，自二十四节气之首「立春」起）。\n *   - 配置项说明：@tx_cookie / @wy_cookie 为可选平台 Cookie（解锁高音质，按账号权限）；\n *     @hyw_key（HYWmusic 卡密）/ @canxiang_token（残像 API）/ @wanfeng_key / @yunmge_token /\n *     @apizero_key 填写后优先使用你的密钥，不填写则使用内置加密默认值（若有）；这些后端\n *     均排在实测可用后端之后，不填写也不影响主力链路。咪咕官方接口与自建 H5 v2.4 的\n *     token/防爬头均为内置固定配置，不需要用户填写。\n */\n\nconst { EVENT_NAMES, request, on, send, utils, env, version, currentScriptInfo } = globalThis.lx\n\n// ==================== 基础工具 ====================\nconst httpFetch = (url, options = {}) => new Promise((resolve, reject) => {\n  request(url, options, (err, resp) => {\n    if (err) return reject(err)\n    let body = resp.body\n    if (typeof body === 'string') {\n      try { body = JSON.parse(body) } catch (e) { /* 保留原始字符串 */ }\n    }\n    resolve({ body, statusCode: resp.statusCode, headers: resp.headers || {} })\n  })\n})\n\nconst md5 = (str) => utils.crypto.md5(str)\n\nconst randomGuid = () => {\n  const hex = '0123456789abcdef'\n  let guid = ''\n  for (let i = 0; i < 32; i++) guid += hex[Math.floor(Math.random() * 16)]\n  return guid\n}\n\nconst objToForm = (obj) => Object.keys(obj || {})\n  .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]))\n  .join('&')\n\n// ==================== 密钥保险库 ====================\n// 设计约定（勿改逻辑）：脚本正文全部明文可读，只有 API 密钥/Token 不以明文出现，\n// 统一以「XOR(VAULT_SEED) + Base64」形式存放在 KEY_VAULT，运行时由 unlockKey 还原。\n// 注意：该方案用于避免密钥被扫描工具直接命中，属于混淆存储，无法对抗刻意逆向。\nconst VAULT_SEED = 'StellarWave@2026#vault'\nconst B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'\n\nconst b64Decode = (str) => {\n  const clean = String(str || '').replace(/=+$/, '')\n  const bytes = []\n  let bits = 0\n  let acc = 0\n  for (let i = 0; i < clean.length; i++) {\n    const idx = B64_ALPHABET.indexOf(clean.charAt(i))\n    if (idx < 0) continue\n    acc = (acc << 6) | idx\n    bits += 6\n    if (bits >= 8) {\n      bits -= 8\n      bytes.push((acc >> bits) & 0xff)\n    }\n  }\n  return bytes\n}\n\nconst unlockKey = (packed) => {\n  const bytes = b64Decode(packed)\n  let out = ''\n  for (let i = 0; i < bytes.length; i++) {\n    out += String.fromCharCode(bytes[i] ^ VAULT_SEED.charCodeAt(i % VAULT_SEED.length))\n  }\n  return out\n}\n\nconst KEY_VAULT = {\n  wanfeng: 'ZRdXXFhXR29YTwd0BgMFVxFOVBAOTGZEVl1eBRE0BEc=',     // 晚风 API 默认密钥\n  yunmge: 'MgQMQVwHRjRYTlJ0AFVRUxNGAkMPQmsWVQ4NB0M0UkRVcQZTUFUWFQVHXhVgQVVeCgRLbg==', // 云萌阁默认 token\n  miguToken: 'GBsLCQcOOzsOAAA5XUVyBBNEV1tCWn1aXFVBPg==',       // 自建咪咕 H5 v2.4 token\n  miguKoneko: 'GhgKGgkYHSI=',                                   // 固定防爬 header: Koneko\n  miguYnx: 'GhgKGgkYHSI=',                                      // 固定防爬 header: ynx\n  miguDes: 'YURXWiUNHSEEDwo1e0dTWFdPWDwYUyAnKiMjLj0kERMGKVNc',  // 固定防爬 header: des\n  miguWen: 'ZUQHXFhQQTJSE1VwU1VRVEdDV0dZQzVCVQlUUUEyUUQ=',       // 温·咪咕公共接口 key\n  canxiang: 'MBULFAUAHDA+AgorV15tBBNEVw==',                     // 残像 API token\n  miguAppToken: 'a0BdWFxQQmdRR1Z0AgICBhZOVEdYQGZNVlhYJEdjVUdWcAcCBHcXT1JHWUVkNVBZX1VGE1Y3UHYGAwZzFkNVQF9GZ0RTVFtVRWNWRlYBAHYAcBRGV0RbR2RHUlxaJ0VlVkJXBQR0BA8VQVZAXjFlR1MpXidEElJGVnABAAEHETBVRVpGYE1WWlpTQWBXQFZ0AQIEBRBAUkdaQGBAVlxfWEFiUk9WcwQGBAAVQlJGX0JlQFZYX1BBblJPVnkBAAEFEEZRRlxEY0BVXlVZNxYnNFV0AgACABBEUkdfRGBEVl5fVUJiUUZUdgZ0BgEWT1JAWTVnQFNfW1lGE1JEUQUECAZzF0JVTF9GZzJQW1lXRBVVM1BxdHYCBhFGVkxZRmVHJ1UtUkFkIEJQeAJ1AwVnMlYzXkxrRlUtVCNLYFlOI3MCAAQEZUBRR1kyEkRdLipQQhQiQyR4c3ECAg==', // 咪咕官方 listen-url v2.4 设备 token\n  miguAversionid: 'FzJcWFRYSm5YRSR1cwIKdxVCWENUNWoyIVwtJTNnVkJccwsHCgEbNCJGVTAXQycvWlkxYllCJHFwcXNwYE9XMC9BakddKFQlShIlRyR0CwALAho3WTNVMRFCXVxVWEVlWEAhBnYAdgUaRyVDLTYRN1NVVVNKFiVGJ3UFdAsPFEFYNi9MEUxdLyglNxQkM115BAIKcBtPIERURmQxXFRaJ0tjWEFdAXYDCwRiQSBHVUVlNVxeVCAzY1lBXXELCQUBGjU=', // 咪咕官方 listen-url v2.4 aversionid\n}\n\n// ==================== 头部配置解析（用户填写优先，默认值兜底） ====================\nconst currentScript = currentScriptInfo\n  ? currentScriptInfo.rawScript\n  : (typeof document !== 'undefined' ? (document.currentScript ? document.currentScript.textContent : '') : '')\n\nconst parseHeader = (str) => {\n  const comment = /^\\/\\*\\*(?:.|\\n)+?\\*\\//.exec(str)\n  const source = comment ? comment[0] : String(str || '')\n  const result = {}\n  const pairs = [\n    { key: 'tx_cookie', regex: /\\*\\s*@tx_cookie\\s+(.+)/ },\n    { key: 'wy_cookie', regex: /\\*\\s*@wy_cookie\\s+(.+)/ },\n    { key: 'hyw_key', regex: /\\*\\s*@hyw_key\\s+(.+)/ },\n    { key: 'canxiang_token', regex: /\\*\\s*@canxiang_token\\s+(.+)/ },\n    { key: 'wanfeng_key', regex: /\\*\\s*@wanfeng_key\\s+(.+)/ },\n    { key: 'yunmge_token', regex: /\\*\\s*@yunmge_token\\s+(.+)/ },\n    { key: 'apizero_key', regex: /\\*\\s*@apizero_key\\s+(.+)/ },\n    { key: 'migu_wen_key', regex: /\\*\\s*@migu_wen_key\\s+(.+)/ },\n  ]\n  for (const { key, regex } of pairs) {\n    const match = regex.exec(source)\n    const val = match ? match[1].trim() : ''\n    result[key] = (!val || val === 'null') ? '' : val\n  }\n  return result\n}\n\nconst config = parseHeader(currentScript)\n\nconst TX_COOKIE = config.tx_cookie\nconst WY_COOKIE = config.wy_cookie\nconst HAS_TX_COOKIE = !!TX_COOKIE\nconst HAS_WY_COOKIE = !!WY_COOKIE\n\n// 用户密钥优先，内置加密默认值兜底\nconst WANFENG_KEY = config.wanfeng_key || unlockKey(KEY_VAULT.wanfeng)\nconst YUNMGE_TOKEN = config.yunmge_token || unlockKey(KEY_VAULT.yunmge)\nconst APIZERO_KEY = config.apizero_key || ''\nconst MIGU_WEN_KEY = config.migu_wen_key || unlockKey(KEY_VAULT.miguWen)\n\n// 自建咪咕 H5 v2.4：维护者固定接口，带固定防爬 headers，不需要用户填写（v0.0.12 约定）\nconst MIGU_H5V24_BASE = 'http://111.170.163.118:3037/migu/url/h5v2.4'\nconst MIGU_H5V24_TOKEN = unlockKey(KEY_VAULT.miguToken)\nconst MIGU_H5V24_KONEKO = unlockKey(KEY_VAULT.miguKoneko)\nconst MIGU_H5V24_YNX = unlockKey(KEY_VAULT.miguYnx)\nconst MIGU_H5V24_DES = unlockKey(KEY_VAULT.miguDes)\n\n// 咪咕官方 listen-url（2026-11-21 实测接口在线；v2.4 内置设备 token 过期时返回软拒，保留兜底）\nconst MIGU_APP_V24 = 'https://app.c.nf.migu.cn/MIGUM2.0/strategy/listen-url/v2.4'\nconst MIGU_APP_V22 = 'https://app.c.nf.migu.cn/MIGUM2.0/strategy/listen-url/v2.2'\nconst MIGU_APP_TOKEN = unlockKey(KEY_VAULT.miguAppToken)\nconst MIGU_AVERSIONID = unlockKey(KEY_VAULT.miguAversionid)\n\n// 其余密钥（卡密/token 同样只走保险库或用户填写；HYW 内置卡密 2026-11-21 实测 401 失效，\n// 春·雨水起改为 @hyw_key 用户填写，不填写则自动跳过该后端）\nconst HYW_CARD_KEY = config.hyw_key || ''\nconst CANXIANG_TOKEN = config.canxiang_token || unlockKey(KEY_VAULT.canxiang)\nconst HYW_API_BASE = 'http://103.79.184.97'\n\n// ==================== 日志输出系统 ====================\n// 控制台实时输出（桌面端开发者工具 / 移动端日志页可见），同时保留最近 300 条环形缓冲；\n// 在脚本控制台执行 __coconutLog.dump() 导出全部日志，__coconutLog.last(20) 查看最近 20 条。\nconst LOG_BUFFER_MAX = 300\nconst LOG_LEVEL_PAD = { debug: 'DEBUG', info: 'INFO ', warn: 'WARN ', error: 'ERROR' }\nconst logBuffer = []\n\nconst logStamp = () => {\n  const d = new Date()\n  const p2 = (n) => (n < 10 ? '0' + n : '' + n)\n  const p3 = (n) => (n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n)\n  return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + '.' + p3(d.getMilliseconds())\n}\n\nconst pushLog = (level, tag, msg) => {\n  const line = '[拾光 ' + logStamp() + ' ' + LOG_LEVEL_PAD[level] + '][' + tag + '] ' + String(msg)\n  logBuffer.push(line)\n  if (logBuffer.length > LOG_BUFFER_MAX) logBuffer.shift()\n  if (level === 'error') console.error(line)\n  else if (level === 'warn') console.warn(line)\n  else console.log(line)\n}\n\nconst Logger = {\n  debug: (tag, msg) => pushLog('debug', tag, msg),\n  info: (tag, msg) => pushLog('info', tag, msg),\n  warn: (tag, msg) => pushLog('warn', tag, msg),\n  error: (tag, msg) => pushLog('error', tag, msg),\n  dump: () => logBuffer.join('\\n'),\n  last: (n) => logBuffer.slice(-(Number(n) || 20)).join('\\n'),\n}\n\nglobalThis.__coconutLog = { dump: Logger.dump, last: Logger.last }\n\n// ==================== 后端失败冷却 ====================\n// 某后端失败后 10 分钟内自动跳过，避免每次播放都重复撞死接口；\n// 若某次取链时该平台全部后端都在冷却中，则忽略冷却照常尝试。\nconst BACKEND_COOLDOWN_MS = 600000\nconst backendCooldown = new Map()\n\nconst cooldownKey = (source, name) => source + '/' + name\n\nconst markBackendFail = (source, name, reason) => {\n  backendCooldown.set(cooldownKey(source, name), { at: Date.now(), reason: String(reason).slice(0, 120) })\n}\n\nconst clearBackendCooldown = (source, name) => {\n  backendCooldown.delete(cooldownKey(source, name))\n}\n\nconst inBackendCooldown = (source, name) => {\n  const hit = backendCooldown.get(cooldownKey(source, name))\n  if (!hit) return false\n  if (Date.now() - hit.at > BACKEND_COOLDOWN_MS) {\n    backendCooldown.delete(cooldownKey(source, name))\n    return false\n  }\n  return true\n}\n\n// ==================== 音质列表（标准 LX + Walnut 移动端扩展档） ====================\n// Walnut 使用 master/atmos_plus/atmos/hires，标准 LX 使用 flac24bit；全部保留，内部统一映射。\nconst MUSIC_QUALITY = {\n  wy: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],\n  kw: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],\n  tx: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],\n  kg: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],\n  mg: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],\n}\nconst MUSIC_SOURCE = Object.keys(MUSIC_QUALITY)\nconst LOWEST_QUALITY = '128k'\n\n// ==================== 各平台音质参数映射 ====================\nconst TX_FILE_CONFIG = {\n  '128k': { s: 'M500', e: '.mp3' },\n  '320k': { s: 'M800', e: '.mp3' },\n  flac: { s: 'F000', e: '.flac' },\n  flac24bit: { s: 'AI00', e: '.flac' },\n}\n\nconst WY_LEVEL_CANDIDATES = {\n  '128k': ['standard'],\n  '320k': ['exhigh'],\n  flac: ['lossless'],\n  flac24bit: ['jymaster', 'hires', 'lossless'],\n}\n\nconst KW_BR_MAP = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac', flac24bit: '4000kflac' }\nconst KW_APIZERO_Q_MAP = { '128k': 'h', '320k': 'p', flac: 'ff', flac24bit: 'ff' }\n\nconst KG_LEVEL_MAP = { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires' }\n\nconst MG_TONE_FLAG_MAP = { '128k': 'PQ', '320k': 'HQ', flac: 'SQ', flac24bit: 'ZQ' }\n\nconst WY_FISH_BR_MAP = { '128k': 128, '320k': 320, flac: 740, flac24bit: 999 }\n\n// ==================== LRU 缓存（15 分钟 / 300 条） ====================\n// 网易等签名 URL 约 20 分钟过期，不能按 6 小时缓存，否则重播会拿到失效链接。\nconst CACHE_TTL_MS = 900000\nconst CACHE_MAX_SIZE = 300\nconst urlCache = new Map()\n\nconst getCachedUrl = (key) => {\n  const entry = urlCache.get(key)\n  if (!entry) return null\n  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {\n    urlCache.delete(key)\n    return null\n  }\n  urlCache.delete(key)\n  urlCache.set(key, entry) // 刷新 LRU 顺序\n  return entry.url\n}\n\nconst setCachedUrl = (key, url) => {\n  if (urlCache.has(key)) urlCache.delete(key)\n  urlCache.set(key, { url, timestamp: Date.now() })\n  if (urlCache.size > CACHE_MAX_SIZE) {\n    const firstKey = urlCache.keys().next().value\n    urlCache.delete(firstKey)\n  }\n}\n\nconst buildCacheKey = (source, songId, quality) => source + '_' + songId + '_' + quality\n\n// ==================== URL 提取与过滤 ====================\nconst normalizeUrl = (url) => (typeof url === 'string' ? url.trim().replace(/\\\\u0026/g, '&') : '')\n\nconst getUrlHost = (url) => {\n  const m = /^https?:\\/\\/([^/\\s?#]+)/i.exec(String(url || ''))\n  return m ? m[1].toLowerCase() : ''\n}\n\n// 通用字段提取：按候选路径依次取首个有效 URL\nconst extractUrl = (d, paths) => {\n  if (!d) return ''\n  for (const path of paths) {\n    let cur = d\n    let ok = true\n    for (const seg of path) {\n      if (cur && typeof cur === 'object' && seg in cur) cur = cur[seg]\n      else { ok = false; break }\n    }\n    if (ok && typeof cur === 'string' && cur.startsWith('http')) return cur\n  }\n  return ''\n}\n\nconst extractAnyPlayableUrl = (d) => extractUrl(d, [\n  ['url'], ['play_url'], ['playUrl'], ['music_url'],\n  ['data'], ['data', 'url'], ['data', 'play_url'], ['data', 'playUrl'], ['data', 'music_url'],\n  ['data', 'data', 'url'], ['data', 'data', 'play_url'],\n  ['result', 'url'], ['result', 'play_url'],\n])\n\n// 酷我部分后端会返回需要 Referer/Cookie 防盗链的地址，LX 播放器无法携带这些头，\n// 这里不做绕过，只识别高风险链接并继续尝试其他后端。\nconst isKuwoHotlinkRiskUrl = (url) => {\n  const u = normalizeUrl(url)\n  const host = getUrlHost(u)\n  if (!host) return true\n  if (host === 'www.kuwo.cn' || host === 'kuwo.cn' || host === 'mobi.kuwo.cn' || host === 'nmobi.kuwo.cn' || host === 'antiserver.kuwo.cn') return true\n  if (u.includes('/url?') || u.includes('/mobi.s') || u.includes('/anti.s')) return true\n  // bitrate$1 为酷我试听片段标记（flac 请求被降级为 0.18MB mp3 试听）\n  if (u.includes('bitrate$1') || u.includes('bitrate$0')) return true\n  if (/防盗链|盗链|forbidden|unauthorized/i.test(u)) return true\n  return false\n}\n\nconst isMiguInvalidUrl = (url) => {\n  const u = normalizeUrl(url)\n  if (!u) return true\n  if (/防盗链|盗链|forbidden|unauthorized|无权限|会员|vip/i.test(u)) return true\n  return false\n}\n\n// QQ 试听片段识别：RS01/RS02 前缀文件为 60 秒试听，不能冒充正曲返回给播放器\nconst isTxTrialUrl = (url) => {\n  const u = normalizeUrl(url)\n  if (!u) return false\n  return /\\/(RS\\d{2})[0-9A-Za-z]+\\.(?:mp3|flac|m4a|aac)/i.test(u)\n}\n\nconst isPlayableUrl = (url, source = '') => {\n  const u = normalizeUrl(url)\n  if (!(u.startsWith('http://') || u.startsWith('https://'))) return false\n  // MF 换源可能跨平台返回 QQ 文件，因此 RS 试听过滤不能只作用于 tx。\n  if (isTxTrialUrl(u)) return false\n  if (source === 'kw' && isKuwoHotlinkRiskUrl(u)) return false\n  if (source === 'mg' && isMiguInvalidUrl(u)) return false\n  return true\n}\n\n// ==================== 网易云官方 EAPI 加密 ====================\nconst aesEncrypt = (data, key, iv, mode) => {\n  if (!version) mode = mode.split('-').pop()\n  return utils.crypto.aesEncrypt(data, mode, key, iv)\n}\n\nconst buf2hex = (buffer) => {\n  if (version) return utils.buffer.bufToString(buffer, 'hex')\n  return [...new Uint8Array(buffer)].map(x => x.toString(16).padStart(2, '0')).join('')\n}\n\nconst wyEapi = (url, object) => {\n  const eapiKey = 'e82ckenh8dichen8'\n  const text = typeof object === 'object' ? JSON.stringify(object) : object\n  const digest = md5('nobody' + url + 'use' + text + 'md5forencrypt')\n  const data = url + '-36cd479b6b5-' + text + '-36cd479b6b5-' + digest\n  return { params: buf2hex(aesEncrypt(data, eapiKey, '', 'aes-128-ecb')).toUpperCase() }\n}\n\n// ==================== gdstudio 通用（网易已验证可用） ====================\n// 公开接口：GET https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=&br=\n// 2026-11 实测 source 仅支持 netease；其余平台由其他后端兜底。\nconst gdstudioNetease = async (songmid, quality) => {\n  const br = WY_FISH_BR_MAP[quality]\n  if (!br) throw new Error('gdstudio 不支持的音质')\n  const res = await httpFetch('https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=' + encodeURIComponent(songmid) + '&br=' + br, {\n    method: 'GET', timeout: 5000,\n    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', Accept: 'application/json' },\n  })\n  const url = normalizeUrl(res.body && res.body.url)\n  if (!url.startsWith('http')) throw new Error('gdstudio: 无数据')\n  return url\n}\n\n// ==================== HYWmusic 通用公益接口 ====================\n// 春·雨水：内置卡密已失效（401 卡密不存在），改为 @hyw_key 用户填写；未填写直接快速失败。\nconst getHywUrl = async (source, songId, quality) => {\n  if (!HYW_CARD_KEY) throw new Error('未配置 @hyw_key（HYW 卡密），已跳过')\n  const res = await httpFetch(HYW_API_BASE + '/api/music/url?source=' + source + '&songId=' + encodeURIComponent(songId) + '&quality=' + encodeURIComponent(quality) + '&key=' + encodeURIComponent(HYW_CARD_KEY), {\n    method: 'GET', timeout: 5000,\n    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json', 'X-Card-Key': HYW_CARD_KEY },\n  })\n  const d = res.body\n  if (d && d.code === 200) {\n    if (d.url) return d.url\n    if (d.data && d.data.url) return d.data.url\n  }\n  throw new Error('HYWmusic: ' + ((d && (d.message || d.msg)) || '无数据'))\n}\n\n// ==================== MusicFree → LX 适配层 ====================\n// 仅移植各插件 getMediaSource 的请求与字段转换，保持单文件 LX 脚本，不加载远程代码。\nconst contentError = (message) => {\n  const error = new Error(message)\n  error.noCooldown = true\n  return error\n}\n\n// Z 系列 QQ v0.4.1：补齐原插件的数字 songId → songmid/mediaMid 转换。\nconst QQ_META_CACHE = new Map()\nconst resolveQQMeta = async (songmid, musicInfo = {}) => {\n  const input = String(songmid || '').replace(/^tx[_-]/i, '').trim()\n  const nested = musicInfo.meta || {}\n  const directMid = String(musicInfo.songmid || nested.songmid || (!/^\\d+$/.test(input) ? input : '')).replace(/^tx[_-]/i, '').trim()\n  const mediaMid = String(musicInfo.strMediaMid || musicInfo.mediaMid || musicInfo.mediaId || nested.strMediaMid || '').trim()\n  if (directMid && !/^\\d+$/.test(directMid)) return { songmid: directMid, mediaMid }\n\n  const numericId = String(musicInfo.songId || musicInfo.id || nested.songId || nested.id || input).replace(/^tx[_-]/i, '').trim()\n  if (!/^\\d+$/.test(numericId)) throw contentError('QQ: 缺少有效的 songmid 或数字 songId')\n  if (QQ_META_CACHE.has(numericId)) return QQ_META_CACHE.get(numericId)\n  const title = String(musicInfo.name || musicInfo.title || '').trim()\n  if (!title) throw contentError('QQ: 数字 songId 需要歌曲名称用于转换')\n\n  // 2026-12-20 起改用 c.y.qq.com 搜索接口：ws.suol.cc 已多次 TLS 失败，不再作为唯一转换来源。\n  let rows = []\n  try {\n    const res = await httpFetch('https://c.y.qq.com/soso/fcgi-bin/client_search_cp?' + objToForm({ p: 1, n: 10, w: title, format: 'json' }), {\n      method: 'GET', timeout: 4500,\n      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/', Accept: 'application/json' },\n    })\n    rows = (res.body && res.body.data && res.body.data.song && res.body.data.song.list) || []\n  } catch (e) {\n    rows = []\n  }\n  if (!Array.isArray(rows) || !rows.length) {\n    throw contentError('QQ: 数字 songId 转换无结果')\n  }\n  const matched = rows.find(row => String(row.songid || row.songId || '') === numericId) || rows[0]\n  const result = {\n    songmid: String(matched.songmid || matched.mid || ''),\n    mediaMid: String(matched.media_mid || matched.strMediaMid || (matched.file && matched.file.media_mid) || ''),\n  }\n  if (!result.songmid) throw contentError('QQ: 搜索结果缺少 songmid')\n  Logger.info('tx', '数字ID转换 ' + numericId + ' -> ' + result.songmid + (result.mediaMid ? ' / mediaMid 已获取' : ''))\n  if (QQ_META_CACHE.size >= 200) QQ_META_CACHE.delete(QQ_META_CACHE.keys().next().value)\n  QQ_META_CACHE.set(numericId, result)\n  return result\n}\n\nconst MF_Z_QQ_QUALITY = { '128k': '128', '320k': '320', flac: 'flac', flac24bit: 'flac' }\nconst mfZQQ = async (songmid, quality, musicInfo = {}) => {\n  const type = MF_Z_QQ_QUALITY[quality]\n  if (!type) throw contentError('Z·QQ: 不支持的音质')\n  const meta = await resolveQQMeta(songmid, musicInfo)\n  const params = { path: 'song/url', id: meta.songmid, type }\n  if (meta.mediaMid && meta.mediaMid !== meta.songmid) params.mediaId = meta.mediaMid\n  const res = await httpFetch('https://ws.suol.cc/qq/qq_php.php?' + objToForm(params), {\n    method: 'GET', timeout: 4500,\n    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/', Accept: 'application/json' },\n  })\n  const d = res.body\n  const url = d && (typeof d.data === 'string' ? d.data : d.data && d.data.url)\n  if (d && Number(d.result) === 100 && url) return normalizeUrl(url).replace(/^http:\\/\\//, 'https://')\n  throw contentError('Z·QQ: ' + ((d && (d.errMsg || d.message || d.msg)) || '无可用直链'))\n}\n\n// Thomas MF：最高档严格按 Master → Hi-Res → Lossless 尝试。\nconst MF_THOMAS_LEVELS = {\n  '128k': ['standard'],\n  '320k': ['exhigh'],\n  flac: ['lossless'],\n  flac24bit: ['jymaster', 'hires', 'lossless'],\n}\nconst mfThomas = async (source, songId, quality) => {\n  const id = String(songId || '').trim()\n  const levels = MF_THOMAS_LEVELS[quality]\n  if (!id) throw contentError('Thomas: 缺少歌曲 ID')\n  if (!levels) throw contentError('Thomas: 不支持的音质')\n  const endpoint = source === 'kw' ? 'kw.php' : source === 'wy' ? 'wy_song_kw.php' : 'kg_song_kw.php'\n  let lastError = '无可用直链'\n  for (const level of levels) {\n    const query = objToForm({ id, type: 'json', level })\n    const res = await httpFetch('https://musicapi.haitangw.net/music/' + endpoint + '?' + query, {\n      method: 'GET', timeout: 4500,\n      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n    })\n    const d = res.body\n    const url = d && d.data && (d.data.url || d.data.music_url)\n    if (!d || Number(d.code) !== 200 || !url || url === 'None') {\n      lastError = (d && (d.msg || d.message)) || lastError\n      continue\n    }\n    // 上游会对不支持的 level 静默降级；M800/M500 等 MP3 不能冒充母带或无损。\n    if ((quality === 'flac' || quality === 'flac24bit') && /\\/(?:M500|M800|C2000|C4000|C6000|O6000)/i.test(url)) {\n      lastError = level + ' 仅返回有损音频'\n      continue\n    }\n    return url\n  }\n  throw contentError('Thomas: ' + lastError)\n}\n\n// ==================== QQ 音乐后端池 ====================\n// 春·谷雨：落月直链前置（实测 VIP 四档可播），其后依次为官方 vkey、免登录 vkey、\n// 旧版 vkeys 接口、MF·Z 与 HYW。最高档使用 14（AI00 母带），16 是 AI 人声消音，禁用。\nconst VKEYS_QUALITY = { '128k': '6', '320k': '8', flac: '11', flac24bit: '14' }\nconst getTxLoginInfo = () => {\n  if (!HAS_TX_COOKIE) return { uin: '0', loginType: 0 }\n  const readCookie = (name) => {\n    const match = new RegExp('(?:^|;\\\\s*)' + name + '=([^;]*)').exec(TX_COOKIE)\n    return match ? decodeURIComponent(match[1]) : ''\n  }\n  const rawUin = readCookie('uin') || readCookie('p_uin') || readCookie('wxuin')\n  const uin = rawUin.replace(/\\D/g, '') || '0'\n  const loginType = !readCookie('uin') && !readCookie('p_uin') && readCookie('wxuin') ? 2 : 1\n  return { uin, loginType }\n}\nconst vkeysQQ = async (songmid, quality, musicInfo = {}) => {\n  const q = VKEYS_QUALITY[quality]\n  if (!q) throw contentError('vkeys: 不支持的音质')\n  const meta = await resolveQQMeta(songmid, musicInfo)\n  const params = { mid: meta.songmid, quality: q }\n  if (meta.mediaMid) params.mediaMid = meta.mediaMid\n  const query = objToForm(params)\n  const res = await httpFetch('https://api.vkeys.cn/v2/music/tencent/geturl?' + query, {\n    method: 'GET', timeout: 5000, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n  })\n  const d = res.body\n  if (d && d.code === 200 && d.data && d.data.url) {\n    if (d.data.quality && /消音|伴奏/.test(d.data.quality)) throw contentError('vkeys: 非原曲高音质')\n    if (isTxTrialUrl(d.data.url)) throw contentError('vkeys: 仅试听片段（RS）')\n    return normalizeUrl(d.data.url).replace(/^http:\\/\\//, 'https://')\n  }\n  throw contentError('vkeys: ' + ((d && d.message) || '无数据'))\n}\n// 落月直链（api.vkeys.cn/music/tencent/song/link）：2026-12-20 实测 VIP《晴天》\n// 128k/320k/FLAC/AI00 母带四档均返回可播直链。该接口在账号风控时会返回\n// 「cookie异常：账号被风控无法获取」（code 110001），因此按「目标档 → 邻近档」重试。\nconst VKEYS_LINK_QUALITY = {\n  '128k': ['6'],\n  '320k': ['8', '6'],\n  flac: ['10', '8'],\n  flac24bit: ['14', '13', '10'],\n}\nconst vkeysLinkQQ = async (songmid, quality, musicInfo = {}) => {\n  const candidates = VKEYS_LINK_QUALITY[quality]\n  if (!candidates) throw contentError('落月直链: 不支持的音质')\n  const meta = await resolveQQMeta(songmid, musicInfo)\n  let lastError = '无可用直链'\n  for (const q of candidates) {\n    const res = await httpFetch('https://api.vkeys.cn/music/tencent/song/link?' + objToForm({ mid: meta.songmid, quality: q }), {\n      method: 'GET', timeout: 5000,\n      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json', Referer: 'https://y.qq.com/' },\n    })\n    const d = res.body\n    const url = normalizeUrl(d && d.data && d.data.url)\n    if (Number(d && d.code) !== 0 || !url) {\n      lastError = (d && d.message) || ('quality ' + q + ' 无数据')\n      continue\n    }\n    if (isTxTrialUrl(url)) { lastError = 'quality ' + q + ' 仅试听片段'; continue }\n    Logger.info('tx', '落月直链 quality=' + q + ' ' + ((d.data && d.data.kbps) || ''))\n    return url.replace(/^http:\\/\\//, 'https://')\n  }\n  throw contentError('落月直链: ' + lastError)\n}\n\n// 免登录 vkey 变体（copws/qq-music-api 与 cnblogs 抓包）：req_1 + guid，\n// loginflag 固定 1、uin 为 0，不携带 Cookie；官方对免费/部分歌曲仍会给出 purl。\nconst txGuestVkey = async (songmid, quality, musicInfo = {}) => {\n  const fileInfo = TX_FILE_CONFIG[quality]\n  if (!fileInfo) throw contentError('QQ免登录vkey: 不支持的音质')\n  const meta = await resolveQQMeta(songmid, musicInfo)\n  const file = fileInfo.s + (meta.mediaMid || meta.songmid) + fileInfo.e\n  const reqData = {\n    req_1: {\n      module: 'vkey.GetVkeyServer', method: 'CgiGetVkey',\n      param: {\n        filename: [file], guid: '10000', songmid: [meta.songmid], songtype: [0],\n        uin: '0', loginflag: 1, platform: '20',\n      },\n    },\n    loginUin: '0',\n    comm: { uin: '0', format: 'json', ct: 24, cv: 0 },\n  }\n  const res = await httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {\n    method: 'POST', timeout: 5000,\n    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/' },\n    body: JSON.stringify(reqData),\n  })\n  const d = res.body\n  const info = d && d.req_1 && d.req_1.data && d.req_1.data.midurlinfo && d.req_1.data.midurlinfo[0]\n  if (info && info.purl) {\n    const sip = (d.req_1.data.sip && d.req_1.data.sip.length) ? d.req_1.data.sip[0] : 'https://ws.stream.qqmusic.qq.com/'\n    const full = sip + info.purl\n    if (isTxTrialUrl(full)) throw contentError('QQ免登录vkey: 仅试听片段（RS）')\n    return normalizeUrl(full).replace(/^http:\\/\\//, 'https://')\n  }\n  throw contentError('QQ免登录vkey: 无数据' + (info && info.result ? '（' + info.result + '）' : ''))\n}\n\nconst TX_BACKENDS = [\n  {\n    name: '落月直链',\n    fetch: vkeysLinkQQ,\n  },\n  {\n    name: 'QQ官方vkey',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const fileInfo = TX_FILE_CONFIG[quality]\n      if (!fileInfo) throw contentError('QQ官方vkey: 不支持的音质')\n      // 文件名使用 strMediaMid，songmid 只作为查询参数；登录时 uin 必须与 Cookie 一致。\n      const meta = await resolveQQMeta(songmid, musicInfo)\n      const mediaMid = meta.mediaMid || meta.songmid\n      const file = fileInfo.s + mediaMid + fileInfo.e\n      const loginInfo = getTxLoginInfo()\n      const reqData = {\n        req_0: {\n          module: 'vkey.GetVkeyServer', method: 'CgiGetVkey',\n          param: {\n            filename: [file], guid: randomGuid(), songmid: [meta.songmid], songtype: [0],\n            uin: loginInfo.uin, loginflag: HAS_TX_COOKIE ? 1 : 0, loginType: loginInfo.loginType, platform: '20',\n          },\n        },\n        loginUin: loginInfo.uin,\n        comm: { uin: loginInfo.uin, format: 'json', ct: 24, cv: 0 },\n      }\n      const headers = { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/' }\n      if (HAS_TX_COOKIE) headers.Cookie = TX_COOKIE\n      const res = await httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', { method: 'POST', timeout: 5000, headers, body: JSON.stringify(reqData) })\n      const d = res.body\n      if (d && d.req_0 && d.req_0.data && d.req_0.data.midurlinfo && d.req_0.data.midurlinfo[0] && d.req_0.data.midurlinfo[0].purl) {\n        const sip = (d.req_0.data.sip && d.req_0.data.sip.length) ? d.req_0.data.sip : ['https://dl.stream.qqmusic.qq.com/']\n        const full = sip[Math.floor(Math.random() * sip.length)] + d.req_0.data.midurlinfo[0].purl\n        if (isTxTrialUrl(full)) throw contentError('QQ官方vkey: 仅试听片段（RS），配置 @tx_cookie 可按账号权限获取')\n        return normalizeUrl(full).replace(/^http:\\/\\//, 'https://')\n      }\n      throw contentError('QQ官方vkey: 无数据')\n    },\n  },\n  {\n    name: 'QQ免登录vkey',\n    fetch: txGuestVkey,\n  },\n  {\n    name: 'vkeys·VIP高音质',\n    fetch: vkeysQQ,\n  },\n  {\n    name: 'MF·Z QQ',\n    fetch: mfZQQ,\n  },\n  {\n    name: 'HYWmusic',\n    fetch: async (songmid, quality) => getHywUrl('tx', songmid, quality),\n  },\n]\n\n// ==================== 网易云后端池 ====================\nconst WY_BACKENDS = [\n  {\n    name: 'MF·Thomas 网易母带',\n    fetch: async (songmid, quality) => mfThomas('wy', songmid, quality),\n  },\n  {\n    name: '网易云官方',\n    fetch: async (songmid, quality) => {\n      const levels = WY_LEVEL_CANDIDATES[quality] || ['standard']\n      const eapiUrl = '/api/song/enhance/player/url/v1'\n      let cookieValue = 'os=pc; appver=; osver=; deviceId=pyncm!'\n      if (HAS_WY_COOKIE) cookieValue = WY_COOKIE + '; ' + cookieValue\n      let lastError = '无数据'\n      for (const level of levels) {\n        const payload = { ids: [Number(songmid)], level, encodeType: 'flac', immerseType: 'c51' }\n        const encrypted = wyEapi(eapiUrl, payload)\n        const res = await httpFetch('https://interface3.music.163.com/eapi/song/enhance/player/url/v1', {\n          method: 'POST', timeout: 5000,\n          headers: {\n            'Content-Type': 'application/x-www-form-urlencoded',\n            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/2.10.2.200154',\n            Referer: 'https://music.163.com/',\n            Cookie: cookieValue,\n          },\n          body: 'params=' + encrypted.params,\n        })\n        const d = res.body\n        const song = d && d.data && d.data[0]\n        if (song && song.url && !song.freeTrialInfo) return song.url\n        lastError = song && song.freeTrialInfo ? 'VIP歌曲仅试听（配置 @wy_cookie 后按账号权限获取）' : level + ' 无数据'\n      }\n      throw contentError('网易云官方: ' + lastError)\n    },\n  },\n  {\n    name: 'gdstudio网易',\n    fetch: async (songmid, quality) => gdstudioNetease(songmid, quality),\n  },\n  {\n    name: 'ikun网易云',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const songId = (musicInfo.hash != null) ? musicInfo.hash : songmid\n      const res = await httpFetch('https://c.wwwweb.top/music/url', {\n        method: 'POST', timeout: 5000,\n        headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.9.0' },\n        body: JSON.stringify({ source: 'wy', musicId: songId, quality }),\n        follow_max: 5,\n      })\n      const d = res.body\n      if (!d || isNaN(Number(d.code))) throw new Error('ikun网易云: 未知错误')\n      if (d.code === 200 && d.url) return d.url\n      if (d.code === 403) throw new Error('ikun网易云: 鉴权失败')\n      if (d.code === 429) throw new Error('ikun网易云: 请求过速')\n      throw new Error('ikun网易云: ' + (d.message || '获取URL失败'))\n    },\n  },\n  {\n    name: '残像WY',\n    fetch: async (songmid, quality) => {\n      const res = await httpFetch('https://api.canxiang.cn/api/wyymusic?token=' + encodeURIComponent(CANXIANG_TOKEN) + '&type=' + encodeURIComponent(quality) + '&id=' + encodeURIComponent(songmid), {\n        method: 'GET', timeout: 4500, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n      })\n      const url = extractAnyPlayableUrl(res.body)\n      if (url) return url\n      throw new Error('残像WY: 无数据')\n    },\n  },\n  {\n    name: 'HYWmusic',\n    fetch: async (songmid, quality) => getHywUrl('wy', songmid, quality),\n  },\n]\n\n// ==================== 酷我后端池 ====================\n// 排序策略（春·惊蛰）：实测支持 320k/FLAC 的 MF·Thomas 前置，手机版/官方/ikun\n// 随后，需 API/Token 的极数/云萌阁/HYW 放最后；已下线接口不进入兜底链。\nconst getKwKeyword = (musicInfo = {}, songmid = '') => {\n  const name = musicInfo.name || musicInfo.songName || musicInfo.title || ''\n  const singer = musicInfo.singer || musicInfo.artist || musicInfo.author || ''\n  return ((name + ' ' + singer).trim()) || String(songmid || '')\n}\n\nconst getKwRid = (musicInfo = {}, songmid = '') => {\n  const rid = musicInfo.rid || musicInfo.musicrid || musicInfo.songmid || musicInfo.id || musicInfo.hash || songmid || ''\n  return String(rid).replace(/^MUSIC_/, '').trim()\n}\n\nconst KW_BACKENDS = [\n  {\n    name: 'MF·Thomas 酷我',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const rid = getKwRid(musicInfo, songmid)\n      if (!rid) throw contentError('Thomas 酷我: 缺少 rid')\n      return mfThomas('kw', rid, quality)\n    },\n  },\n  {\n    name: '酷我手机版',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const br = KW_BR_MAP[quality]\n      if (!br) throw new Error('酷我手机版: 不支持的音质')\n      const rid = getKwRid(musicInfo, songmid)\n      if (!rid) throw new Error('酷我手机版: 缺少 rid')\n      const res = await httpFetch('https://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + encodeURIComponent(rid) + '&br=' + br, {\n        method: 'GET', timeout: 5000, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n      })\n      const d = res.body\n      if (d && d.code === 200 && d.data && d.data.url) return d.data.url\n      if (d && d.code === 200 && d.data && d.data.surl) return d.data.surl\n      throw new Error('酷我手机版: 无数据')\n    },\n  },\n  {\n    name: '酷我官方',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const br = KW_BR_MAP[quality]\n      if (!br) throw new Error('酷我官方: 不支持的音质')\n      const rid = getKwRid(musicInfo, songmid)\n      if (!rid) throw new Error('酷我官方: 缺少 rid')\n      const res = await httpFetch('https://mobi.kuwo.cn/mobi.s?f=web&rid=' + encodeURIComponent(rid) + '&br=' + br + '&source=jiakong&type=convert_url_with_sign&surl=1', {\n        method: 'GET', timeout: 5000, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n      })\n      const d = res.body\n      if (d && d.code === 200 && d.data && d.data.surl) return d.data.surl\n      if (d && d.code === 200 && d.data && d.data.url) return d.data.url\n      throw new Error('酷我官方: 无数据')\n    },\n  },\n  {\n    name: 'ikun酷我',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const songId = getKwRid(musicInfo, songmid)\n      if (!songId) throw new Error('ikun酷我: 缺少 rid')\n      const res = await httpFetch('https://c.wwwweb.top/music/url', {\n        method: 'POST', timeout: 5000,\n        headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.9.0' },\n        body: JSON.stringify({ source: 'kw', musicId: songId, quality }),\n      })\n      const d = res.body\n      if (d && d.code === 200 && d.url && !isKuwoHotlinkRiskUrl(d.url)) return d.url\n      throw new Error('ikun酷我: ' + ((d && (d.message || d.msg)) || '无数据'))\n    },\n  },\n  {\n    name: '极数本源酷我',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const q = KW_APIZERO_Q_MAP[quality]\n      if (!q) throw new Error('极数本源酷我: 不支持的音质')\n      const keyword = getKwKeyword(musicInfo, songmid)\n      if (!keyword) throw new Error('极数本源酷我: 缺少关键词')\n      const headers = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }\n      if (APIZERO_KEY) headers['X-Api-Key'] = APIZERO_KEY\n      let musicId = String(musicInfo.rid || musicInfo.musicrid || '').replace(/^MUSIC_/, '').trim()\n      if (!musicId || !/^\\d+$/.test(musicId)) {\n        const searchUrl = 'https://apione.apibyte.cn/kwmusic?action=search&type=music&page=0&size=5&quality=' + encodeURIComponent(q) + '&keyword=' + encodeURIComponent(keyword)\n        const searchRes = await httpFetch(searchUrl, { method: 'GET', timeout: 5000, headers })\n        const rows = (searchRes.body && Array.isArray(searchRes.body.data)) ? searchRes.body.data : []\n        musicId = (rows[0] && (rows[0].rid || rows[0].music_id || rows[0].id)) || ''\n      }\n      if (!musicId) throw new Error('极数本源酷我: 缺少 music_id')\n      const res = await httpFetch('https://apione.apibyte.cn/kwmusic?action=music_url&music_id=' + encodeURIComponent(musicId) + '&quality=' + encodeURIComponent(q), {\n        method: 'GET', timeout: 5000, headers,\n      })\n      const play = extractAnyPlayableUrl(res.body)\n      if (play && !isKuwoHotlinkRiskUrl(play)) return play\n      throw new Error('极数本源酷我: 无可用直链')\n    },\n  },\n  {\n    name: '云萌阁酷我',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      if (!YUNMGE_TOKEN) throw new Error('云萌阁酷我: 未配置 token')\n      const keyword = getKwKeyword(musicInfo, songmid)\n      if (!keyword) throw new Error('云萌阁酷我: 缺少歌曲名')\n      const res = await httpFetch('https://api.yunmge.com/api/song_kuwo?token=' + encodeURIComponent(YUNMGE_TOKEN) + '&name=' + encodeURIComponent(keyword) + '&n=1&num=10', {\n        method: 'GET', timeout: 5000, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n      })\n      const d = res.body\n      const list = (d && d.data && d.data.all_bitrates) || (d && d.all_bitrates) || []\n      const prefer = quality === '128k' ? [128, '128', '128kmp3']\n        : quality === '320k' ? [320, '320', '320kmp3', 128, '128kmp3']\n          : [128, '128', '128kmp3', 320, '320kmp3', 2000, 'flac']\n      let picked = ''\n      if (Array.isArray(list)) {\n        for (const p of prefer) {\n          const item = list.find(x => x && (x.bitrate === p || x.label === p) && x.play_url)\n          if (item) { picked = item.play_url; break }\n        }\n        if (!picked) {\n          const first = list.find(x => x && x.play_url)\n          if (first) picked = first.play_url\n        }\n      }\n      const play = picked || extractAnyPlayableUrl(d)\n      if (play && !isKuwoHotlinkRiskUrl(play)) return play\n      throw new Error('云萌阁酷我: ' + ((d && d.msg) || '无可用直链'))\n    },\n  },\n  {\n    name: 'HYWmusic',\n    fetch: async (songmid, quality) => getHywUrl('kw', songmid, quality),\n  },\n]\n\n// ==================== 酷狗后端池 ====================\n// 酷狗 v5 签名直连（gateway.kugou.com/v5/url，2026-11-21 实测免费歌曲返回直链）\nconst KG_V5_SIGN_A = 'OIlwieks28dk2k092lksi2UIkp'\nconst KG_V5_KEY_SEED = '57ae12eb6890223e355ccfcb74edf70d'\n\nconst sortedParams = (obj, sep) => {\n  const keys = Object.keys(obj).sort()\n  return keys.map((k, i) => k + '=' + obj[k] + (i !== keys.length - 1 ? sep : '')).join('')\n}\n\nconst kgV5Url = async (hash, albumId, albumAudioId, quality) => {\n  const qMap = { '128k': '128', '320k': '320', flac: 'flac', flac24bit: 'high' }\n  const normalizedHash = String(hash || '').toLowerCase()\n  const mid = randomGuid()\n  const appid = '1005'\n  const userid = '0'\n  // Thomas MF 修正版：key 必须混入 appid / mid / userid，旧版只签 hash 会被上游拒绝。\n  const key = md5(normalizedHash + KG_V5_KEY_SEED + appid + mid + userid)\n  const params = {\n    quality: qMap[quality] || '128', hash: normalizedHash, mid, appid, userid, key,\n    album_id: albumId || '0', album_audio_id: albumAudioId || '0',\n    clienttime: Math.floor(Date.now() / 1000), token: '', area_code: 1, module: '',\n    ssa_flag: 'is_fromtrack', clientver: '12029', vipType: 6, ptype: 0,\n    auth: '', mtype: 0, behavior: 'play', pid: 2, dfid: '-', pidversion: 3001,\n    secret: randomGuid(),\n  }\n  const signature = md5(KG_V5_SIGN_A + sortedParams(params, '') + KG_V5_SIGN_A)\n  const api = 'https://gateway.kugou.com/v5/url?' + sortedParams(params, '&') + '&signature=' + signature\n  const res = await httpFetch(api, {\n    method: 'GET', timeout: 4500,\n    headers: {\n      'User-Agent': 'Android800-AndroidPhone-12029-56-0-starlive-ctnet(13)',\n      'KG-THash': '595ff94', 'KG-FAKE': userid, 'KG-Rec': '1', 'KG-RC': '1',\n      'x-router': 'tracker.kugou.com',\n    },\n  })\n  const d = res.body\n  if (d && d.status === 1 && Array.isArray(d.url) && d.url[0]) return d.url[0]\n  if (d && d.status === 2) throw contentError('酷狗v5: 需要会员/付费（无登录态仅试听）')\n  throw new Error('酷狗v5: ' + ((d && (d.err_code || d.status)) || '无数据'))\n}\n\nconst KG_BACKENDS = [\n  {\n    name: 'MF·Thomas 酷狗',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const hash = musicInfo.hash || musicInfo.songmid || songmid\n      if (!hash) throw contentError('Thomas 酷狗: 缺少 hash')\n      return mfThomas('kg', hash, quality)\n    },\n  },\n  {\n    name: '酷狗v5签名',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const hash = musicInfo.hash || musicInfo.songmid || songmid\n      if (!hash) throw new Error('酷狗v5: 缺少 hash')\n      return kgV5Url(\n        hash,\n        musicInfo.albumId || musicInfo.album_id || '',\n        musicInfo.albumAudioId || musicInfo.album_audio_id || '',\n        quality,\n      )\n    },\n  },\n  {\n    name: '酷狗官方',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const hash = musicInfo.hash || musicInfo.songmid || songmid\n      if (!hash) throw new Error('酷狗官方: 缺少 hash')\n      const albumId = musicInfo.albumId || ''\n      const mid = randomGuid()\n      const res = await httpFetch('https://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=' + encodeURIComponent(hash) + '&dfid=-&appid=1014&platid=4&album_id=' + encodeURIComponent(albumId) + '&ctype=51&mid=' + mid + '&clientver=10000', {\n        method: 'GET', timeout: 5000,\n        headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/', Cookie: 'kg_mid=' + mid },\n      })\n      const d = res.body\n      if (d && d.status === 1 && d.data && d.data.play_backup_url) return d.data.play_backup_url\n      if (d && d.status === 1 && d.data && d.data.play_url) return d.data.play_url\n      throw new Error('酷狗官方: 无数据')\n    },\n  },\n  {\n    name: 'HYWmusic',\n    fetch: async (songmid, quality) => getHywUrl('kg', songmid, quality),\n  },\n]\n\n// ==================== 咪咕后端池 ====================\n// 排序策略（春·惊蛰）：实测可用的 MF 咪咕 PC / 温·咪咕前置；旧官方 v2.2、直接源、\n// 自建 H5/v2.4 依次兜底，需要用户 key 的 HYW 放最后。\nconst extractMiguUrl = (d) => extractUrl(d, [\n  ['url'], ['playUrl'], ['play_url'],\n  ['data'], ['data', 'url'], ['data', 'playUrl'], ['data', 'play_url'],\n  ['data', 'data', 'url'], ['data', 'data', 'playUrl'],\n  ['data', 'walkmanInfo', 'playUrl'], ['walkmanInfo', 'playUrl'],\n  ['result', 'url'], ['result', 'playUrl'],\n])\n\nconst getMiguContentIds = (musicInfo = {}, fallback = '') => {\n  const contentId = musicInfo.contentId || musicInfo.content_id || musicInfo.contentid || musicInfo.songId || musicInfo.songid || musicInfo.id || fallback\n  const copyrightId = musicInfo.copyrightId || musicInfo.copyright_id || musicInfo.copyrightid || musicInfo.songmid || musicInfo.hash || fallback\n  return { contentId: String(contentId || '').trim(), copyrightId: String(copyrightId || '').trim() }\n}\n\n// LX 的咪咕 musicInfo 通常只带 copyrightId（songmid），没有真实 contentId；\n// 而自建 H5 v2.4 接口的 contentId 必须是真实值，否则上游 500。\n// 这里用咪咕公开搜索接口按「歌名 + 歌手」匹配，解析出真实 contentId/copyrightId 并缓存。\nconst MIGU_ID_CACHE_TTL_MS = 21600000 // 6 小时\nconst miguIdCache = new Map()\n\nconst fetchMiguSearch = async (keyword) => {\n  const url = 'https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/search_all.do?text='\n    + encodeURIComponent(keyword)\n    + '&pageNo=1&pageSize=10&searchSwitch=' + encodeURIComponent('{\"song\":1}')\n  const res = await httpFetch(url, {\n    method: 'GET', timeout: 5000,\n    headers: {\n      'User-Agent': 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36',\n      Accept: 'application/json',\n      Referer: 'https://m.music.migu.cn/',\n    },\n  })\n  const d = res.body\n  const rows = (d && d.songResultData && d.songResultData.result) || []\n  return Array.isArray(rows) ? rows : []\n}\n\nconst normalizeCn = (s) => String(s || '').toLowerCase().replace(/\\s+/g, '').replace(/[(（].*?[)）]/g, '')\n\nconst resolveMiguIds = async (musicInfo = {}, songmid = '') => {\n  const cacheKey = 'mgid_' + songmid\n  const cached = miguIdCache.get(cacheKey)\n  if (cached && Date.now() - cached.timestamp < MIGU_ID_CACHE_TTL_MS) return cached.ids\n\n  // 已同时具备真实 contentId 与 copyrightId 时直接使用，不再额外搜索。\n  const supplied = getMiguContentIds(musicInfo, songmid)\n  const hasSuppliedContentId = !!(musicInfo.contentId || musicInfo.content_id || musicInfo.contentid)\n  if (hasSuppliedContentId && supplied.contentId && supplied.copyrightId) {\n    miguIdCache.set(cacheKey, { ids: supplied, timestamp: Date.now() })\n    return supplied\n  }\n\n  // 先按歌名+歌手匹配，再按歌名匹配\n  const name = musicInfo.name || musicInfo.songName || musicInfo.title || ''\n  const singer = musicInfo.singer || musicInfo.artist || musicInfo.author || ''\n  const candidates = []\n  if (name && singer) candidates.push((name + ' ' + singer).trim())\n  if (name) candidates.push(name)\n\n  const normName = normalizeCn(name)\n  const normSinger = normalizeCn(singer)\n  for (const keyword of candidates) {\n    let rows = []\n    try { rows = await fetchMiguSearch(keyword) } catch (e) { rows = [] }\n    let hit = null\n    for (const row of rows) {\n      if (!row || !row.contentId || !row.copyrightId) continue\n      const rowName = normalizeCn(row.name)\n      const rowSinger = normalizeCn((row.singers || []).map(x => x && x.name).join(','))\n      const nameOk = normName ? (rowName === normName || rowName.indexOf(normName) >= 0) : true\n      const singerOk = normSinger ? rowSinger.indexOf(normSinger) >= 0 : true\n      if (nameOk && singerOk) { hit = row; break }\n    }\n    if (!hit) continue\n    const ids = { contentId: String(hit.contentId).trim(), copyrightId: String(hit.copyrightId).trim() }\n    miguIdCache.set(cacheKey, { ids, timestamp: Date.now() })\n    return ids\n  }\n\n  // 搜索无结果：回退到 musicInfo 自带字段（若有真实 contentId 则可用）\n  const guess = getMiguContentIds(musicInfo, songmid)\n  const hasRealContentId = !!(musicInfo.contentId || musicInfo.content_id || musicInfo.contentid)\n  if (hasRealContentId && guess.contentId && guess.copyrightId) {\n    miguIdCache.set(cacheKey, { ids: guess, timestamp: Date.now() })\n    return guess\n  }\n  throw new Error('咪咕搜索解析: 未匹配到歌曲（' + String(name || songmid || '').slice(0, 40) + '）')\n}\n\nconst miguFetchH5v24 = async (ids, toneFlag) => {\n  const api = MIGU_H5V24_BASE\n    + '?token=' + encodeURIComponent(MIGU_H5V24_TOKEN)\n    + '&contentId=' + encodeURIComponent(ids.contentId)\n    + '&copyrightId=' + encodeURIComponent(ids.copyrightId)\n    + '&toneFlag=' + encodeURIComponent(toneFlag)\n  const res = await httpFetch(api, {\n    method: 'GET', timeout: 4000,\n    headers: {\n      'User-Agent': 'Mozilla/5.0 (Linux; Android)',\n      Koneko: MIGU_H5V24_KONEKO,\n      ynx: MIGU_H5V24_YNX,\n      des: MIGU_H5V24_DES,\n      Accept: 'application/json',\n    },\n  })\n  const d = res.body\n  const play = extractMiguUrl(d)\n  if (play && !isMiguInvalidUrl(play)) return play\n  throw new Error('自建咪咕H5v2.4: ' + ((d && (d.msg || d.message)) || '无可用直链'))\n}\n\n// 咪咕官方 listen-url v2.4：songId 用 copyrightId（resourceType=E），返回 data[0].url\nconst miguAppV24 = async (copyrightId, toneFlag) => {\n  const api = MIGU_APP_V24 + '?netType=01&resourceType=E&songId=' + encodeURIComponent(copyrightId) + '&toneFlag=' + encodeURIComponent(toneFlag)\n  const res = await httpFetch(api, {\n    method: 'GET', timeout: 5000,\n    headers: {\n      channel: '014000D',\n      token: MIGU_APP_TOKEN,\n      aversionid: MIGU_AVERSIONID,\n      'User-Agent': 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36',\n    },\n  })\n  const d = res.body\n  const list = (d && d.data) || []\n  const url = (Array.isArray(list) ? list[0] : list) && (Array.isArray(list) ? list[0].url : list.url)\n  const play = normalizeUrl(url || '')\n  if (play && !isMiguInvalidUrl(play)) return play\n  throw new Error('咪咕官方v2.4: ' + ((d && d.info) || '无可用直链'))\n}\n\n// 咪咕官方 listen-url v2.2：轻头（channel+uid），返回 data.url\nconst miguAppV22 = async (copyrightId, toneFlag) => {\n  const api = MIGU_APP_V22 + '?netType=01&resourceType=E&songId=' + encodeURIComponent(copyrightId) + '&toneFlag=' + encodeURIComponent(toneFlag)\n  const res = await httpFetch(api, {\n    method: 'GET', timeout: 5000,\n    headers: { channel: '0146951', uid: '0', 'User-Agent': 'Mozilla/5.0 (Linux; Android 12)' },\n  })\n  const d = res.body\n  let play = normalizeUrl((d && d.data && (d.data.url || d.data.playUrl)) || '')\n  if (play.startsWith('//')) play = 'https:' + play\n  if (play && !isMiguInvalidUrl(play)) return play\n  throw new Error('咪咕官方v2.2: ' + ((d && d.info) || '无可用直链'))\n}\n\n// Domdkw/MusicFree-migu：先取公开 PQ，再按原插件规则替换音质目录和扩展名。\nconst MIGU_MF_QUALITY = { '128k': 'PQ', '320k': 'HQ', flac: 'SQ', flac24bit: 'ZQ24' }\nconst MIGU_MF_PATH = {\n  LQ: encodeURI('全曲试听/Mp3_64_22_16'),\n  PQ: encodeURI('标清高清/MP3_128_16_Stero'),\n  HQ: encodeURI('标清高清/MP3_320_16_Stero'),\n  SQ: encodeURI('歌曲下载/flac'),\n  ZQ24: encodeURI('歌曲下载/flac_24bit'),\n}\nconst MIGU_MF_EXT = { LQ: '.mp3', PQ: '.mp3', HQ: '.mp3', SQ: '.flac', ZQ24: '.flac' }\n\nconst convertMiguQualityUrl = (url, quality) => {\n  const target = MIGU_MF_QUALITY[quality]\n  if (!target) throw contentError('咪咕PC: 不支持的音质')\n  const clean = normalizeUrl(url).split('?')[0]\n  const from = Object.keys(MIGU_MF_PATH).find(key => clean.includes(MIGU_MF_PATH[key]))\n  if (!from) throw contentError('咪咕PC: 无法识别音质目录')\n  let converted = clean.replace(MIGU_MF_PATH[from], MIGU_MF_PATH[target])\n  const fromExt = MIGU_MF_EXT[from]\n  if (fromExt && converted.toLowerCase().endsWith(fromExt)) {\n    converted = converted.slice(0, -fromExt.length) + MIGU_MF_EXT[target]\n  }\n  return converted\n}\n\nconst miguPcV1 = async (songmid, quality, musicInfo = {}) => {\n  const ids = await resolveMiguIds(musicInfo, songmid)\n  const query = objToForm({\n    contentId: ids.contentId, copyrightId: ids.copyrightId,\n    resourceType: String(musicInfo.resourceType || musicInfo.resource_type || '2'), toneFlag: 'PQ',\n  })\n  const res = await httpFetch('https://app.c.vip.migu.cn/MIGUM3.0/strategy/pc/listen/v1.0?' + query, {\n    method: 'GET', timeout: 4500,\n    headers: { Channel: '014X031', 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n  })\n  const d = res.body\n  if (d && String(d.code) === '000000' && d.data && d.data.url) {\n    return convertMiguQualityUrl(d.data.url, quality)\n  }\n  throw contentError('咪咕PC: ' + ((d && d.info) || '无可用直链'))\n}\n\n// 温·咪咕 MF（101.200.224.166/musicfree/wmg.js）：搜索补全 ID 后取真实 contentId。\nconst miguWen = async (songmid, quality, musicInfo = {}) => {\n  if (!MIGU_WEN_KEY) throw contentError('温·咪咕: 未配置 @migu_wen_key')\n  const ids = await resolveMiguIds(musicInfo, songmid)\n  const toneFlag = quality === '320k' ? 'HQ' : (quality === 'flac' || quality === 'flac24bit') ? 'SQ' : 'PQ'\n  const query = objToForm({\n    key: MIGU_WEN_KEY, action: 'musicSource', id: ids.contentId,\n    copyright_id: ids.copyrightId, resource_type: '2', quality: toneFlag,\n  })\n  const res = await httpFetch('http://101.200.224.166/musicfree/index.php?' + query, {\n    method: 'GET', timeout: 4500,\n    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },\n  })\n  const d = res.body\n  if (d && d.url) return d.url\n  throw contentError('温·咪咕: ' + ((d && (d.message || d.msg || d.error)) || '无可用直链'))\n}\n\nconst MG_BACKENDS = [\n  {\n    name: 'MF·咪咕 PC',\n    fetch: miguPcV1,\n  },\n  {\n    name: 'MF·温 咪咕',\n    fetch: miguWen,\n  },\n  {\n    name: '咪咕官方v2.2',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const ids = getMiguContentIds(musicInfo, songmid)\n      const copyrightId = ids.copyrightId || songmid\n      if (!copyrightId) throw new Error('咪咕官方v2.2: 缺少 copyrightId')\n      return miguAppV22(copyrightId, MG_TONE_FLAG_MAP[quality] || 'PQ')\n    },\n  },\n  {\n    name: 'Migu直接源',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const level = MG_TONE_FLAG_MAP[quality] || 'PQ'\n      const ids = getMiguContentIds(musicInfo, songmid)\n      const copyrightId = ids.copyrightId || songmid\n      const res = await httpFetch('https://music.migu.cn/v3/api/music/audioPlayer/getPlayInfo?copyrightId=' + encodeURIComponent(copyrightId) + '&type=1&level=' + level, {\n        method: 'GET', timeout: 5000,\n        headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.migu.cn/' },\n      })\n      const d = res.body\n      const play = extractMiguUrl(d)\n      if (play && !isMiguInvalidUrl(play)) return play\n      throw new Error('Migu直接源: 无数据')\n    },\n  },\n  {\n    name: 'Migu API',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const qualityParam = MG_TONE_FLAG_MAP[quality] || 'PQ'\n      const ids = getMiguContentIds(musicInfo, songmid)\n      const copyrightId = ids.copyrightId || songmid\n      const res = await httpFetch('https://app.c.nf.migu.cn/MIGUM2.0/strategy/listen-url/v2.2?copyrightId=' + encodeURIComponent(copyrightId) + '&quality=' + qualityParam, {\n        method: 'GET', timeout: 5000,\n        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json', Referer: 'https://app.c.nf.migu.cn/' },\n      })\n      const d = res.body\n      const play = extractMiguUrl(d)\n      if (play && !isMiguInvalidUrl(play)) return play\n      throw new Error('Migu API: ' + ((d && (d.info || d.msg)) || '无数据'))\n    },\n  },\n  {\n    name: '自建咪咕H5v2.4',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      if (!MIGU_H5V24_BASE || !MIGU_H5V24_TOKEN) throw new Error('自建咪咕H5v2.4: 未配置接口')\n      const toneFlag = MG_TONE_FLAG_MAP[quality] || 'PQ'\n      // 优先用 musicInfo 自带的真实 contentId；失败则走搜索解析兜底\n      const guess = getMiguContentIds(musicInfo, songmid)\n      const hasRealContentId = !!(musicInfo.contentId || musicInfo.content_id || musicInfo.contentid)\n      if (hasRealContentId && guess.contentId && guess.copyrightId) {\n        try { return await miguFetchH5v24(guess, toneFlag) } catch (e) { /* 落入搜索解析兜底 */ }\n      }\n      const ids = await resolveMiguIds(musicInfo, songmid)\n      return miguFetchH5v24(ids, toneFlag)\n    },\n  },\n  {\n    name: '咪咕官方v2.4',\n    fetch: async (songmid, quality, musicInfo = {}) => {\n      const ids = getMiguContentIds(musicInfo, songmid)\n      const copyrightId = ids.copyrightId || songmid\n      if (!copyrightId) throw new Error('咪咕官方v2.4: 缺少 copyrightId')\n      return miguAppV24(copyrightId, MG_TONE_FLAG_MAP[quality] || 'PQ')\n    },\n  },\n  {\n    name: 'HYWmusic',\n    fetch: async (songmid, quality) => getHywUrl('mg', songmid, quality),\n  },\n]\n\n// ==================== 统一音源注册表 ====================\n// 平台名称、音质和后端在同一处注册，事件处理与初始化不再各自维护映射。\nconst SOURCE_CONFIG = {\n  wy: { name: '网易云音乐', qualitys: MUSIC_QUALITY.wy, backends: WY_BACKENDS },\n  kw: { name: '酷我音乐', qualitys: MUSIC_QUALITY.kw, backends: KW_BACKENDS },\n  tx: { name: 'QQ音乐', qualitys: MUSIC_QUALITY.tx, backends: TX_BACKENDS },\n  kg: { name: '酷狗音乐', qualitys: MUSIC_QUALITY.kg, backends: KG_BACKENDS },\n  mg: { name: '咪咕音乐', qualitys: MUSIC_QUALITY.mg, backends: MG_BACKENDS },\n}\n\n// ==================== 歌曲 ID 提取与音质候选 ====================\nconst getSongIdBySource = (source, musicInfo = {}) => {\n  if (source === 'kw') return getKwRid(musicInfo)\n  if (source === 'kg') return musicInfo.hash || musicInfo.songmid || musicInfo.id || musicInfo.albumAudioId || ''\n  if (source === 'mg') return musicInfo.copyrightId || musicInfo.copyright_id || musicInfo.contentId || musicInfo.songmid || musicInfo.id || musicInfo.hash || ''\n  if (source === 'tx') return musicInfo.songmid || musicInfo.mediaMid || musicInfo.strMediaMid || musicInfo.songId || musicInfo.id || musicInfo.hash || ''\n  if (source === 'wy') return musicInfo.hash || musicInfo.songmid || musicInfo.id || '' // LX 网易源 hash 即数字 id\n  return musicInfo.hash || musicInfo.songmid || musicInfo.id || ''\n}\n\nconst uniq = (arr) => {\n  const list = []\n  for (const item of arr) {\n    if (item && !list.includes(item)) list.push(item)\n  }\n  return list\n}\n\n// 从请求档位逐级向下回退，避免 flac 不可用时直接跳到 128k；故障路由在同一请求内\n// 不会重复消耗后续音质的预算，内容缺失/无权限则允许继续降级。\nconst QUALITY_ORDER = ['flac24bit', 'flac', '320k', '128k']\nconst WALNUT_QUALITY_ALIAS = { master: 'flac24bit', atmos_plus: 'flac24bit', atmos: 'flac24bit', hires: 'flac24bit' }\nconst getQualityCandidates = (source, requestedQuality) => {\n  const supported = MUSIC_QUALITY[source] || [LOWEST_QUALITY]\n  const normalized = WALNUT_QUALITY_ALIAS[requestedQuality] || requestedQuality\n  const requested = supported.includes(normalized) ? normalized : LOWEST_QUALITY\n  const start = QUALITY_ORDER.indexOf(requested)\n  const candidates = uniq(QUALITY_ORDER.slice(start < 0 ? QUALITY_ORDER.length - 1 : start))\n    .filter(q => supported.includes(q))\n  return candidates.length ? candidates : [LOWEST_QUALITY]\n}\n\n// ==================== 核心请求（日志 + 冷却 + 时间预算 + 顺序兜底） ====================\n// 调度策略：顺序兜底 + 路由级冷却 + 单后端硬超时 + 逐级降音质。\n// 网络/协议故障才冷却；歌曲不存在、未配置、无权限等内容错误不影响其他歌曲。\n// Walnut 主流程默认 8 秒超时，留 1 秒给脚本桥接与播放器，避免 URL 已生成却被客户端取消。\nconst REQUEST_BUDGET_MS = 7000\nconst MIN_ATTEMPT_BUDGET_MS = 1200\nconst BACKEND_TIMEOUT_MS = 4500\nconst CONTENT_ERROR_PATTERN = /缺少|不支持|未配置|会员|付费|试听|无权限|无数据|歌曲下线|未匹配|暂无音源|鉴权失败|无可用直链/\n\nconst shouldCooldown = (error) => {\n  const reason = (error && error.message) || String(error)\n  return !(error && error.noCooldown) && !CONTENT_ERROR_PATTERN.test(reason)\n}\n\nconst withTimeout = (promise, timeout, name) => new Promise((resolve, reject) => {\n  const timer = setTimeout(() => reject(new Error(name + ': 后端硬超时')), timeout)\n  Promise.resolve(promise).then((value) => {\n    clearTimeout(timer)\n    resolve(value)\n  }, (error) => {\n    clearTimeout(timer)\n    reject(error)\n  })\n})\n\nconst handleGetMusicUrl = async (source, musicInfo = {}, quality = LOWEST_QUALITY) => {\n  const t0 = Date.now()\n  let songId = getSongIdBySource(source, musicInfo)\n  if (!songId && source === 'mg') {\n    // 咪咕兜底：musicInfo 缺少 ID 时允许纯搜索解析（按歌名+歌手）\n    const name = musicInfo.name || musicInfo.songName || musicInfo.title || ''\n    const singer = musicInfo.singer || musicInfo.artist || musicInfo.author || ''\n    if ((name + singer).trim()) songId = 'search:' + name + ' ' + singer\n  }\n  if (!songId) {\n    Logger.error(source, '无法获取歌曲ID（musicInfo 缺少 id/hash/rid/copyrightId 等字段）')\n    throw new Error('无法获取歌曲ID')\n  }\n\n  const sourceConfig = SOURCE_CONFIG[source]\n  const backends = sourceConfig && sourceConfig.backends\n  if (!backends || !backends.length) {\n    Logger.error(source, '未知音源或没有可用后端: ' + source)\n    throw new Error('未知音源或没有可用后端: ' + source)\n  }\n\n  const qualityCandidates = getQualityCandidates(source, quality)\n  const deadline = t0 + REQUEST_BUDGET_MS\n\n  // 失败冷却：跳过近期失败过的后端；若该平台全部后端都在冷却中则照常尝试\n  const cooling = backends.filter(b => inBackendCooldown(source, b.name))\n  const hot = backends.filter(b => !inBackendCooldown(source, b.name))\n  const tryList = hot.length ? hot : backends\n  if (cooling.length && hot.length) {\n    Logger.info(source, '冷却跳过 ' + cooling.length + ' 个后端: ' + cooling.map(b => b.name).join(', '))\n  }\n  Logger.info(source, '取链开始 songId=' + songId + ' 请求音质=' + quality\n    + ' 候选音质=' + qualityCandidates.join('/')\n    + ' 后端=' + tryList.length + '/' + backends.length\n    + (hot.length ? '' : '（全部冷却中，忽略冷却照常尝试）'))\n\n  const errors = []\n  const attemptedQualities = []\n  const failedRoutes = new Set()\n  let budgetExhausted = false\n\n  outer:\n  for (const targetQuality of qualityCandidates) {\n    attemptedQualities.push(targetQuality)\n    const cacheKey = buildCacheKey(source, songId, targetQuality)\n    const cached = getCachedUrl(cacheKey)\n    if (cached) {\n      Logger.info(source, '缓存命中 ' + songId + ' ' + targetQuality + '（总耗时 ' + (Date.now() - t0) + 'ms）')\n      return cached\n    }\n\n    for (const backend of tryList) {\n      const routeKey = cooldownKey(source, backend.name)\n      // 网络故障已在本次请求中确认，后续音质不再重复撞击同一路由。\n      if (failedRoutes.has(routeKey)) continue\n      const remaining = deadline - Date.now()\n      if (remaining < MIN_ATTEMPT_BUDGET_MS) {\n        budgetExhausted = true\n        Logger.warn(source, '时间预算用尽（' + REQUEST_BUDGET_MS + 'ms），停止后续尝试')\n        break outer\n      }\n      const at = Date.now()\n      try {\n        const url = await withTimeout(\n          backend.fetch(songId, targetQuality, musicInfo),\n          Math.min(BACKEND_TIMEOUT_MS, remaining),\n          backend.name,\n        )\n        const ms = Date.now() - at\n        if (isPlayableUrl(url, source)) {\n          const clean = normalizeUrl(url)\n          setCachedUrl(cacheKey, clean)\n          clearBackendCooldown(source, backend.name)\n          Logger.info(source, backend.name + ' 成功 ' + targetQuality + ' ' + ms + 'ms -> ' + clean.slice(0, 80))\n          Logger.info(source, '取链完成 总耗时 ' + (Date.now() - t0) + 'ms（后端 ' + backend.name + '，音质 ' + targetQuality + '）')\n          return clean\n        }\n        markBackendFail(source, backend.name, '返回无效URL')\n        failedRoutes.add(routeKey)\n        Logger.warn(source, backend.name + ' 返回无效URL ' + ms + 'ms（冷却 ' + Math.round(BACKEND_COOLDOWN_MS / 60000) + ' 分钟）')\n        errors.push(targetQuality + ' ' + backend.name + ': 返回无效URL')\n      } catch (e) {\n        const ms = Date.now() - at\n        const reason = (e && e.message) || String(e)\n        const cool = shouldCooldown(e)\n        if (cool) {\n          markBackendFail(source, backend.name, reason)\n          failedRoutes.add(routeKey)\n        }\n        Logger.warn(source, backend.name + ' 失败 ' + ms + 'ms ' + reason + (cool ? '' : '（内容错误，不冷却）'))\n        errors.push(targetQuality + ' ' + backend.name + ': ' + reason)\n      }\n    }\n  }\n\n  const head = budgetExhausted\n    ? '时间预算用尽，部分后端未及尝试（耗时 ' + (Date.now() - t0) + 'ms，已尝试音质：' + attemptedQualities.join(', ') + '）'\n    : '所有后端均失败（耗时 ' + (Date.now() - t0) + 'ms，已尝试音质：' + attemptedQualities.join(', ') + '）'\n  const summary = head + '\\n' + errors.join('\\n')\n  Logger.error(source, '取链失败 ' + songId + ' —— ' + summary.replace(/\\n/g, ' | '))\n  throw new Error(summary)\n}\n\n// ==================== 事件注册 ====================\non(EVENT_NAMES.request, ({ action, source, info }) => {\n  switch (action) {\n    case 'musicUrl':\n      return handleGetMusicUrl(source, info.musicInfo, info.type)\n        .then(url => Promise.resolve(url))\n        .catch(err => Promise.reject(err))\n    default:\n      return Promise.reject(new Error('action not support: ' + action))\n  }\n})\n\n// ==================== 初始化 ====================\nconst musicSources = {}\nMUSIC_SOURCE.forEach((item) => {\n  const source = SOURCE_CONFIG[item]\n  musicSources[item] = {\n    name: source.name,\n    type: 'music',\n    actions: ['musicUrl'],\n    qualitys: source.qualitys,\n  }\n})\n\nsend(EVENT_NAMES.inited, { openDevTools: false, sources: musicSources })\n\n// 启动日志（同时写入环形缓冲，可用 __coconutLog.dump() 导出）\nLogger.info('INIT', '拾光音源 春·谷雨 已加载完成 (' + (env || 'unknown') + (version ? '，LX ' + version : '') + ')')\nLogger.info('INIT', '平台顺序: ' + MUSIC_SOURCE.join(' -> '))\nLogger.info('INIT', '后端数: ' + MUSIC_SOURCE.map(key => SOURCE_CONFIG[key].name + '=' + SOURCE_CONFIG[key].backends.length).join(' | '))\nLogger.info('INIT', '兜底策略: MF/LX 顺序兜底 + 路由冷却 ' + Math.round(BACKEND_COOLDOWN_MS / 60000) + ' 分钟 + 单后端 ' + BACKEND_TIMEOUT_MS + 'ms + 总预算 ' + REQUEST_BUDGET_MS + 'ms')\nLogger.info('INIT', '可选配置: @tx_cookie ' + (HAS_TX_COOKIE ? '已填写' : '未填')\n  + ' | @wy_cookie ' + (HAS_WY_COOKIE ? '已填写' : '未填')\n  + ' | @hyw_key ' + (HYW_CARD_KEY ? '已填写' : '未填')\n  + ' | @canxiang_token ' + (config.canxiang_token ? '已填写' : '使用内置')\n  + ' | @wanfeng_key/@yunmge_token/@apizero_key ' + ((config.wanfeng_key || config.yunmge_token || config.apizero_key) ? '部分已填' : '未填（用内置默认值）')\n  + ' | @migu_wen_key ' + (config.migu_wen_key ? '已填写' : '使用公共默认值'))\n" },
    { id: "xingchen", label: "星尘", src: "/*\n * @name 星尘音乐源\n * @description 全平台多源音源 · 星尘自研调度内核，多接口竞速、校验、缓存、打分\n * @version 1.1.0\n * @base 星尘音乐源·终章 1.1.0 (2026-11-15)\n * @note 竞速调度引擎统一接口池 std_* 子源并发择优，自动降级、宿主与后缀校验、体积防伪\n */\nconst { EVENT_NAMES, request, on, send } = globalThis.lx;\nconst XINGCHEN_KEY = '199c87dfb00e56ff8fd604c8adadafcece8f08d490a327ba78067bc1a3736663';\nconst NKI_KEY = 'ed34917b6e3ca97d609a82e73c82599c176a07a4bcad5f5f7ab4ee95b3fa90ba';\nconst HYW_KEY = '6C1F-53W0-GRKI-EVFG';\nconst CUNYU_TOKEN= 'mwu4zgfLyMiYmMzIzdm5mZiYnZbLzwm4';\nconst MIGU_KEY = '60b0413e3e00aecbd56257f60e803e02';\nconst IKUN_KEY = 'IKM-P18300001-HBtJk8EzMwCBW1v6-t4';\nconst IKUN_KEY2 = 'IKM-P79900001-787LKHVGzFxOQFIc-vM';\nconst CACHE_TTL = 20 * 60 * 1000;\nconst CACHE_MAX = 300;\nconst INFLIGHT_MAX = 5;\nconst PENDING_MAX = 6;\nconst PENDING_MAX_AGE = 120 * 1000;\nconst STATS_DECAY = 0.99;\nconst STATS_LIMIT = 200;\nconst MIN_SAMPLES = 3;\nconst NO_SOURCE_TTL = 30 * 60 * 1000;\nconst PLAY_LEVEL = '320k';\nconst STRICT_LEVELS = ['master', 'jymaster', 'hires', 'flac24bit', 'flac', 'atmos', 'atmos_plus', 'sky', 'jyeffect'];\nconst PLAY_TOTAL_TIMEOUT = 8000;\nconst DOWNLOAD_TOTAL_TIMEOUT = 10000;\nconst SIZE_PROBE_TIMEOUT = 5000;\nconst LOG_SUBSOURCE = false;\nconst STRICT_HOST = false;\nconst STRICT_SUFFIX = true;\nconst ENABLE_SIZE_CHECK = true;\nconst LOG_SIZE_CHECK = true;\nconst SOURCE_STEP_GAP = 0;\nconst KW_FALLBACK = {\ntx: true,\nwy: true,\nkg: true,\nmg: true,\n};\nconst KW_FALLBACK_DELAY = 500;\nconst ENABLE_MIGU_MAGIC = true;\nconst MIGU_REVERSE_RULES = {\n'hires': [\n{ re: /\\/歌曲下载\\/flac\\//i, to: '/歌曲下载/flac_24bit/', ext: '.flac' },\n{ re: /\\/标清高清\\/MP3_(128|320)_16_Stero\\//i, to: '/歌曲下载/flac_24bit/', ext: '.flac' },\n{ re: /\\/歌曲下载\\/MP3_(128|320)_16_Stero\\//i, to: '/歌曲下载/flac_24bit/', ext: '.flac' },\n],\n'flac24bit': [\n{ re: /\\/歌曲下载\\/flac\\//i, to: '/歌曲下载/flac_24bit/', ext: '.flac' },\n{ re: /\\/标清高清\\/MP3_(128|320)_16_Stero\\//i, to: '/歌曲下载/flac_24bit/', ext: '.flac' },\n{ re: /\\/歌曲下载\\/MP3_(128|320)_16_Stero\\//i, to: '/歌曲下载/flac_24bit/', ext: '.flac' },\n],\n'flac': [\n{ re: /\\/歌曲下载\\/flac_24bit\\//i, to: '/歌曲下载/flac/', ext: '.flac' },\n{ re: /\\/标清高清\\/MP3_(128|320)_16_Stero\\//i, to: '/歌曲下载/flac/', ext: '.flac' },\n{ re: /\\/歌曲下载\\/MP3_(128|320)_16_Stero\\//i, to: '/歌曲下载/flac/', ext: '.flac' },\n],\n'320k': [\n{ re: /\\/歌曲下载\\/flac_24bit\\//i, to: '/标清高清/MP3_320_16_Stero/', ext: '.mp3' },\n{ re: /\\/歌曲下载\\/flac\\//i, to: '/标清高清/MP3_320_16_Stero/', ext: '.mp3' },\n{ re: /\\/标清高清\\/MP3_128_16_Stero\\//i, to: '/标清高清/MP3_320_16_Stero/', ext: '.mp3' },\n{ re: /\\/歌曲下载\\/MP3_(128|320)_16_Stero\\//i, to: '/标清高清/MP3_320_16_Stero/', ext: '.mp3' },\n],\n'128k': [\n{ re: /\\/歌曲下载\\/flac_24bit\\//i, to: '/标清高清/MP3_128_16_Stero/', ext: '.mp3' },\n{ re: /\\/歌曲下载\\/flac\\//i, to: '/标清高清/MP3_128_16_Stero/', ext: '.mp3' },\n{ re: /\\/标清高清\\/MP3_320_16_Stero\\//i, to: '/标清高清/MP3_128_16_Stero/', ext: '.mp3' },\n{ re: /\\/歌曲下载\\/MP3_(128|320)_16_Stero\\//i, to: '/标清高清/MP3_128_16_Stero/', ext: '.mp3' },\n],\n'master': [],\n'atmos': [],\n'atmos_plus': [],\n};\nconst PLAY_ORDER = {\ntx: ['tx_cy', 'tx_ly', 'tx_yx', 'tx_ht', 'tx_ikun', 'tx_nki', 'tx_tang', 'tx_xhs', 'tx_hyw', 'tx_ikun2', 'tx_zddyr', 'tx_anime'],\nwy: ['wy_cy', 'wy_ikun', 'wy_ikun_key', 'wy_nx', 'wy_hyw', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_zddyr', 'wy_qgg', 'wy_nanorocky', 'wy_bugpk', 'wy_xt', 'wy_xtv2', 'wy_ikun2', 'wy_gdstudio', 'wy_anime', 'wy_cy2'],\nkg: ['kg_ht', 'kg_zddyr', 'kg_hyw', 'kg_ikun', 'kg_ikun2', 'kg_anime'],\nkw: ['kw_mobi', 'kw_car', 'kw_zx', 'kw_ht', 'kw_ikun', 'kw_ikun2', 'kw_anime'],\nmg: ['mg_sy', 'mg_wen', 'mg_zddyr', 'mg_zddyr2'],\n};\nconst DOWNLOAD_ORDER = {\ntx: {\nmaster: ['tx_yx', 'tx_ly', 'tx_ht', 'tx_zddyr', 'tx_ikun', 'tx_ikun2', 'tx_anime'],\natmos_plus: ['tx_ly', 'tx_yx', 'tx_ht', 'tx_ikun', 'tx_ikun2'],\natmos: ['tx_ly', 'tx_yx', 'tx_ht', 'tx_ikun', 'tx_ikun2', 'tx_anime', 'tx_tang'],\njyeffect: ['tx_ly'],\nsky: ['tx_ly'],\nhires: ['tx_ly', 'tx_yx', 'tx_ikun', 'tx_ikun2', 'tx_tang'],\nflac24bit: ['tx_ly', 'tx_ht', 'tx_hyw', 'tx_yx', 'tx_ikun', 'tx_ikun2', 'tx_tang'],\nflac: ['tx_ly', 'tx_ht', 'tx_hyw', 'tx_yx', 'tx_ikun', 'tx_ikun2', 'tx_cy', 'tx_tang', 'tx_anime'],\n},\nwy: {\nmaster: ['wy_ikun', 'wy_ikun_key', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_nanorocky', 'wy_bugpk', 'wy_ikun2',],\njymaster: ['wy_ikun', 'wy_ikun_key', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_nanorocky', 'wy_bugpk', 'wy_ikun2', ],\natmos: ['wy_nx', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_ikun', 'wy_ikun_key', 'wy_nanorocky', 'wy_bugpk', 'wy_ikun2', ],\nsky: ['wy_nx', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_nanorocky', 'wy_bugpk', 'wy_cy2'],\njyeffect: ['wy_nx', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_nanorocky', 'wy_bugpk', ],\natmos_plus: ['wy_cy', 'wy_nx', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_zddyr', 'wy_nanorocky', 'wy_bugpk', 'wy_ikun', 'wy_ikun_key', 'wy_ikun2', 'wy_cy2'],\nhires: ['wy_cy', 'wy_ikun', 'wy_ikun_key', 'wy_nx', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_hyw', 'wy_zddyr', 'wy_qgg', 'wy_nanorocky', 'wy_bugpk', 'wy_xt', 'wy_xtv2', 'wy_ikun2', ],\nflac24bit: ['wy_cy', 'wy_ikun', 'wy_ikun_key', 'wy_nx', 'wy_ht', 'wy_ht2', 'wy_ht3', 'wy_hyw', 'wy_zddyr', 'wy_qgg', 'wy_nanorocky', 'wy_bugpk', 'wy_xt', 'wy_xtv2', 'wy_ikun2', ],\nflac: ['wy_ht', 'wy_ht2', 'wy_ht3', 'wy_nx', 'wy_ikun', 'wy_ikun_key', 'wy_cy', 'wy_hyw', 'wy_zddyr', 'wy_qgg', 'wy_nanorocky', 'wy_bugpk', 'wy_xt', 'wy_xtv2', 'wy_ikun2', 'wy_gdstudio', 'wy_cy2'],\n},\nkg: {\nmaster: ['kg_ht', 'kg_zddyr', 'kg_ikun', 'kg_ikun2', 'kg_anime'],\nhires: ['kg_hyw', 'kg_ht', 'kg_zddyr', 'kg_ikun', 'kg_ikun2'],\natmos: ['kg_ht', 'kg_ikun', 'kg_ikun2'],\nflac24bit: ['kg_hyw', 'kg_ht', 'kg_zddyr', 'kg_ikun', 'kg_ikun2'],\nflac: ['kg_ht', 'kg_zddyr', 'kg_hyw', 'kg_ikun', 'kg_ikun2', 'kg_anime'],\n},\nkw: {\nmaster: ['kw_zx', 'kw_mobi', 'kw_ht', 'kw_ikun', 'kw_ikun2'],\natmos_plus: ['kw_zx', 'kw_mobi', 'kw_ht', 'kw_ikun', 'kw_ikun2'],\natmos: ['kw_zx', 'kw_mobi', 'kw_ht', 'kw_ikun', 'kw_ikun2'],\nhires: ['kw_car', 'kw_mobi', 'kw_ht', 'kw_ikun', 'kw_ikun2'],\nflac24bit: ['kw_car', 'kw_mobi', 'kw_ht', 'kw_ikun', 'kw_ikun2'],\nflac: ['kw_car', 'kw_mobi', 'kw_ht', 'kw_ikun', 'kw_ikun2', 'kw_anime'],\n},\nmg: {\nhires: [ 'mg_wen', 'mg_sy','mg_zddyr', 'mg_zddyr2'],\nflac24bit: [ 'mg_wen', 'mg_sy','mg_zddyr', 'mg_zddyr2'],\nflac: [ 'mg_wen', 'mg_sy','mg_zddyr', 'mg_zddyr2'],\n},\n};\nconst PLATFORM_HOSTS = {\ntx: ['stream.qqmusic.qq.com', 'qqmusic.qq.com', 'bdycdn.cn', 'bdycdn.com', 'tc.qq.com', 'isure6.ptqqmusic.gitv.tv', 'aqqmusic.tc.qq.com', 'ws.stream.qqmusic.qq.com'],\nwy: ['music.126.net', '126.net', 'metingapi.nanorocky.top', 'kuwo.cn', 'kuwo.com', '175.27.166.236'],\nkg: ['kugou.com', 'bdycdn.cn', 'bdycdn.com', 'kuwo.cn', 'kuwo.com', '175.27.166.236'],\nkw: ['kuwo.cn', 'kuwo.com', '175.27.166.236'],\nmg: ['migu.cn', 'freetyst.nf.migu.cn', 'kuwo.cn', 'kuwo.com', '175.27.166.236'],\n};\nfunction hostOk(url, platform) {\nif (!url || !platform) return false;\nconst hosts = PLATFORM_HOSTS[platform];\nif (!hosts) return true;\nconst low = String(url).toLowerCase();\nfor (let i = 0; i < hosts.length; i++) if (low.indexOf(hosts[i]) >= 0) return true;\nreturn false;\n}\nfunction suffixOk(url, quality) {\nconst lowUrl = String(url).toLowerCase();\nif (lowUrl.indexOf('.mflac') >= 0 || lowUrl.indexOf('mgg') >= 0) {\nreturn false;\n}\nconst isLossless = STRICT_LEVELS.indexOf(quality) >= 0;\nif (!isLossless) return true;\nif (quality === 'atmos' || quality === 'atmos_plus') {\nif (lowUrl.indexOf('.mp3') >= 0) return false;\nreturn true;\n}\nif (lowUrl.indexOf('.mp3') >= 0 || lowUrl.indexOf('.m4a') >= 0 || lowUrl.indexOf('m800') >= 0) {\nreturn false;\n}\nreturn true;\n}\nfunction isTrialUrl(url) {\nconst low = String(url || '').toLowerCase();\nlet features = [];\nif (/music\\.163\\.com\\/song\\/media\\/outer\\/url/i.test(low)) features.push('网易云外链');\nif (/\\/outer\\/url/i.test(low) || /\\/song\\/media\\/outer/i.test(low)) features.push('外链跳转器');\nif (/fcg_pyq_play/i.test(low)) features.push('非音频网页');\nif (/\\/rs02[0-9a-z]+\\.mp3/i.test(low)) features.push('QQ铃声截断(RS02)');\nif (/trial|试听|audition|preview|free.?trial/i.test(low)) features.push('trial关键词');\nif (/_30\\.(mp3|flac|m4a|aac)|30s\\.(mp3|flac|m4a|aac)|short\\.(mp3|flac|m4a)/i.test(low)) features.push('30s文件');\nif (/cdn-img\\.gitcode\\.com/i.test(low)) features.push('gitcode假试听');\nreturn features.length > 0 ? features.join(', ') : null;\n}\nfunction log() {\nif (!LOG_SUBSOURCE) return;\ntry {\nconst a = Array.prototype.slice.call(arguments);\nconsole.log.apply(console, a);\n} catch (e) {}\n}\nfunction isValidUrl(u) { return typeof u === 'string' && /^https?:\\/\\//i.test(u); }\nfunction httpsToHttp(u) { return String(u || '').replace(/^https:\\/\\//i, 'http://'); }\nfunction b64Encode(str) {\ntry {\nconst lxBuf = globalThis.lx && globalThis.lx.utils && globalThis.lx.utils.buffer;\nif (lxBuf && lxBuf.from) return lxBuf.bufToString(lxBuf.from(str, 'utf-8'), 'base64');\n} catch (e) {}\ntry {\nif (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf-8').toString('base64');\n} catch (e) {}\ntry { return btoa(unescape(encodeURIComponent(str))); } catch (e) { return ''; }\n}\nfunction parseSize(s) {\nif (!s) return 0;\nif (typeof s === 'number') return s > 0 ? s : 0;\nconst m = String(s).trim().match(/^([\\d.]+)\\s*([KMGT]?)B?$/i);\nif (!m) return 0;\nconst n = parseFloat(m[1]);\nconst unit = (m[2] || '').toUpperCase();\nconst mul = { '': 1, K: 1024, M: 1048576, G: 1073741824, T: 1099511627776 }[unit] || 1;\nreturn n * mul;\n}\nfunction fmtMB(n) { return (n / 1048576).toFixed(1) + 'M'; }\nfunction expectedSize(mi, quality) {\nif (!mi) return 0;\nconst aliases = {\n'hires': ['hires', 'flac24bit'],\n'flac24bit': ['flac24bit', 'hires'],\n'master': ['master', 'flac24bit'],\n'atmos': ['atmos', 'flac24bit'],\n'atmos_plus': ['atmos_plus', 'flac24bit'],\n'sky': ['sky', 'flac24bit'],\n'jyeffect': ['jyeffect', 'flac24bit']\n};\nconst checkKeys = aliases[quality] || [quality];\nif (mi._types) {\nfor (let i = 0; i < checkKeys.length; i++) {\nconst k = checkKeys[i];\nif (mi._types[k] && mi._types[k].size) {\nreturn parseSize(mi._types[k].size);\n}\n}\n}\nif (Array.isArray(mi.types)) {\nfor (let i = 0; i < checkKeys.length; i++) {\nconst k = checkKeys[i];\nfor (let j = 0; j < mi.types.length; j++) {\nif (mi.types[j].type === k) return parseSize(mi.types[j].size);\n}\n}\n}\nreturn 0;\n}\nasync function probeUrl(url) {\ntry {\nconst finalRes = await httpRequest(url, {\nmethod: 'GET',\nheaders: { 'Range': 'bytes=0-0', 'User-Agent': 'Mozilla/5.0 (Linux; Android 13)' },\ntimeout: SIZE_PROBE_TIMEOUT,\n});\nconst h = (finalRes.headers || {});\nconst cr = String(h['content-range'] || '');\nconst m = cr.match(/\\/(\\d+)/);\nlet size = 0;\nif (m) size = parseInt(m[1], 10);\nelse if (h['content-length']) size = parseInt(h['content-length'], 10) || 0;\nreturn { size: size };\n} catch (e) {\nreturn { size: 0 };\n}\n}\nfunction httpRequest(url, options) {\noptions = options || { method: 'GET' };\nreturn new Promise(function (resolve, reject) {\nrequest(url, Object.assign({ timeout: 12000 }, options), function (err, res) {\nif (err) return reject(new Error('请求错误: ' + err.message));\nlet body = res && res.body;\nif (typeof body === 'string') {\nconst t = body.trim();\nif (t.charAt(0) === '{' || t.charAt(0) === '[') { try { body = JSON.parse(t); } catch (e) {} }\n}\nresolve({ statusCode: (res && res.statusCode) || 0, headers: (res && res.headers) || {}, body: body });\n});\n});\n}\nasync function httpGet(url, params, headers) {\nlet full = url;\nif (params) {\nconst qs = Object.keys(params).filter(function (k) { return params[k] !== undefined && params[k] !== null; })\n.map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');\nif (qs) full += (url.indexOf('?') >= 0 ? '&' : '?') + qs;\n}\nconst opts = { method: 'GET' };\nif (headers) opts.headers = headers;\nconst res = await httpRequest(full, opts);\nif (res.statusCode >= 400) throw new Error('HTTP ' + res.statusCode);\nreturn res.body;\n}\nasync function httpPost(url, body, headers) {\nconst opts = { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body) };\nconst res = await httpRequest(url, opts);\nif (res.statusCode >= 400) throw new Error('HTTP ' + res.statusCode);\nreturn res.body;\n}\nfunction pickField(obj, paths) {\nfor (let i = 0; i < paths.length; i++) {\nconst ks = paths[i].split('.');\nlet v = obj;\nfor (let j = 0; j < ks.length; j++) {\nif (v == null) { v = undefined; break; }\nconst k = ks[j];\nconst m = k.match(/^([^\\[]+)\\[(\\d+)\\]$/);\nif (m) { const t = v[m[1]]; v = t == null ? undefined : t[parseInt(m[2], 10)]; }\nelse v = v[k];\n}\nif (isValidUrl(v)) return httpsToHttp(v);\n}\nreturn null;\n}\nfunction idOf(mi, platform) {\nif (!mi) return '';\nlet cand = '';\nif (platform === 'tx') cand = mi.songmid || mi.mid || mi.id || '';\nelse if (platform === 'kg') cand = mi.hash || mi.songmid || String(mi.id || '').replace(/^kg_/, '') || '';\nelse if (platform === 'mg') cand = mi.copyrightId || mi.songmid || mi.id || '';\nelse cand = mi.songmid || mi.id || '';\nreturn String(cand).replace(/^(kw_|qq_|wy_|kg_|mg_)/, '');\n}\nfunction miguCopyrightId(mi) {\nif (!mi) return '';\nif (mi.copyrightId) return String(mi.copyrightId);\nconst raw = String(mi.id || mi.songmid || '').replace(/^mg_/, '');\nif (raw && /[A-Za-z]/.test(raw)) return raw;\nreturn '';\n}\nasync function miguInternalId(mi) {\nconst cid = miguCopyrightId(mi);\nif (cid) {\ntry {\nconst info = await httpGet('http://101.200.224.166/musicfree/index.php',\n{ key: MIGU_KEY, action: 'musicInfo', copyright_id: cid });\nif (info && info.music && info.music.id) return String(info.music.id);\n} catch (e) {}\n}\nreturn idOf(mi, 'mg');\n}\nlet xhTk = '', xhTs = 0, xhPrm = null;\nasync function xhGetTk() {\nif (xhTk && Date.now() - xhTs < 240000) return xhTk;\nif (xhPrm) return xhPrm;\nxhPrm = (async () => {\nconst r = await httpGet('https://yy.zddyr.top/lx/api/token.php',\n{ device_id: 'lx-online-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4) },\n{ 'User-Agent': 'lx-music', 'X-Client': 'XingChenMusicSource/v3.2.17 (Android)' });\nif (!r?.data?.token) throw new Error('token.php 无 token');\nxhTk = r.data.token; xhTs = Date.now();\nreturn xhTk;\n})().finally(() => { xhPrm = null; });\nreturn xhPrm;\n}\nconst urlCache = new Map();\nconst sidMap = new Map();\nconst noSourceMap = new Map();\nconst inflight = {};\nconst pending = [];\nlet currentPlayingKey = null;\nconst stats = { play: {}, download: {} };\nfunction markNoSource(source, mid) {\nif (!mid) return;\nnoSourceMap.set(source + ':' + mid, Date.now() + NO_SOURCE_TTL);\n}\nfunction isNoSource(source, mid) {\nif (!mid) return false;\nconst key = source + ':' + mid;\nconst expire = noSourceMap.get(key);\nif (!expire) return false;\nif (Date.now() > expire) { noSourceMap.delete(key); return false; }\nreturn true;\n}\nfunction scoreKey(sid, quality) { return quality ? (sid + '@' + quality) : sid; }\nfunction recOk(action, key, ms) {\nconst s = stats[action];\nif (!s[key]) s[key] = { ok: 0, fail: 0, ms: 0, n: 0 };\nconst e = s[key];\nif (e.n >= STATS_LIMIT) { e.ok *= .5; e.fail *= .5; e.ms *= .5; e.n *= .5; }\ne.ok = e.ok * STATS_DECAY + 1;\ne.fail *= STATS_DECAY;\ne.ms = e.ms * STATS_DECAY + (ms || 0);\ne.n = e.n * STATS_DECAY + 1;\n}\nfunction recFail(action, key) {\nconst s = stats[action];\nif (!s[key]) s[key] = { ok: 0, fail: 0, ms: 0, n: 0 };\nconst e = s[key];\nif (e.n >= STATS_LIMIT) { e.ok *= .5; e.fail *= .5; e.ms *= .5; e.n *= .5; }\ne.fail = e.fail * STATS_DECAY + 1;\ne.ok *= STATS_DECAY;\ne.n = e.n * STATS_DECAY + 1;\n}\nfunction sortByScore(action, list, quality) {\nlist.sort(function (a, b) {\nconst sa = stats[action][scoreKey(a, quality)] || stats[action][a];\nconst sb = stats[action][scoreKey(b, quality)] || stats[action][b];\nif (!sa && !sb) return 0;\nif (!sa) return -1;\nif (!sb) return 1;\nconst ra = sa.ok / (sa.ok + sa.fail + 1);\nconst rb = sb.ok / (sb.ok + sb.fail + 1);\nif (Math.abs(ra - rb) > 0.1) return rb - ra;\nconst msA = sa.n > 0 ? sa.ms / sa.n : Infinity;\nconst msB = sb.n > 0 ? sb.ms / sb.n : Infinity;\nreturn msA - msB;\n});\nreturn list;\n}\nfunction buildCacheKey(source, mi, quality) {\nlet id = '';\nif (source === 'kg') id = (mi && (mi.hash || mi.songmid || String(mi.id || '').replace(/^kg_/, ''))) || '';\nelse if (source === 'mg') id = (mi && (mi.copyrightId || mi.songmid || mi.id)) || '';\nelse id = (mi && (mi.songmid || mi.id || mi.mid)) || '';\nconst title = (mi && (mi.title || mi.name)) || '';\nconst artist = (mi && (mi.artist || mi.singer)) || '';\nconst fb = title + '|' + artist;\nreturn source + ':' + (id || fb) + ':' + quality;\n}\nfunction getCachedUrl(key) {\nconst item = urlCache.get(key);\nif (!item) return null;\nif (Date.now() > item.expireAt) {\nurlCache.delete(key);\nsidMap.delete(String(item.url));\nreturn null;\n}\nreturn item.url;\n}\nfunction setCachedUrl(key, url) {\nif (!isValidUrl(url)) return false;\nconst isPhp = url.toLowerCase().indexOf('.php') >= 0;\nurlCache.set(key, { url: url, expireAt: Date.now() + Math.max(60 * 1000, isPhp ? CACHE_TTL - 15 * 60 * 1000 : CACHE_TTL), ts: Date.now() });\nif (urlCache.size > CACHE_MAX) {\nconst arr = [];\nurlCache.forEach(function (v, k) { arr.push([k, v]); });\narr.sort(function (a, b) { return a[1].ts - b[1].ts; });\nfor (let i = 0; i < arr.length - CACHE_MAX; i++) {\nconst evicted = urlCache.get(arr[i][0]);\nif (evicted) sidMap.delete(String(evicted.url));\nurlCache.delete(arr[i][0]);\n}\n}\nreturn true;\n}\nfunction cleanupCache() {\nconst now = Date.now();\nconst toDel = [];\nurlCache.forEach(function (v, k) { if (now > v.expireAt) toDel.push(k); });\nfor (let i = 0; i < toDel.length; i++) {\nconst v = urlCache.get(toDel[i]);\nif (v) sidMap.delete(String(v.url));\nurlCache.delete(toDel[i]);\n}\nnoSourceMap.forEach(function (expire, key) {\nif (now > expire) noSourceMap.delete(key);\n});\n}\nfunction isPendingExpired(e) { return Date.now() - e.pendingTs >= PENDING_MAX_AGE; }\nfunction cleanupExpiredPending() {\nfor (let i = pending.length - 1; i >= 0; i--) {\nif (isPendingExpired(pending[i])) {\nconst e = pending.splice(i, 1)[0];\nif (e.reject) e.reject(new Error('pending timeout'));\n}\n}\n}\nfunction pumpPendingToInflight() {\ncleanupExpiredPending();\nwhile (Object.keys(inflight).length < INFLIGHT_MAX && pending.length > 0) {\nconst e = pending.shift();\nif (isPendingExpired(e)) { if (e.reject) e.reject(new Error('pending timeout')); continue; }\nstartInflight(e);\n}\n}\nfunction startInflight(entry) {\nentry.ts = Date.now();\ninflight[entry.id] = entry;\n(async function () {\nlet url = null;\ntry { url = await fetchUrlBySource(entry.source, entry.musicInfo, entry.quality); }\ncatch (e) { log(' ⛔ 获取失败 | ' + entry.id + ' | ' + e.message); }\nif (isValidUrl(url)) {\nsetCachedUrl(entry.key, url);\nlog(' ✅ 获取成功 | ' + entry.id);\nif (entry.resolve) entry.resolve(url);\n} else {\nif (entry.reject) entry.reject(new Error('音源返回了无效的播放地址'));\n}\nif (inflight[entry.id] === entry) delete inflight[entry.id];\npumpPendingToInflight();\n})();\n}\nfunction evictOldestInflight(protectId) {\nwhile (Object.keys(inflight).length >= INFLIGHT_MAX) {\nlet oid = null, ots = Infinity;\nfor (const id in inflight) {\nif (id === protectId || id === currentPlayingKey) continue;\nif (inflight[id].ts < ots) { ots = inflight[id].ts; oid = id; }\n}\nif (!oid) break;\nconst e = inflight[oid]; e.pendingTs = Date.now(); delete inflight[oid];\nif (pending.length >= PENDING_MAX) { const d = pending.shift(); if (d.reject) d.reject(new Error('pending overflow')); }\npending.push(e);\n}\n}\nasync function getOrFetchUrl(source, mi, quality) {\nconst key = buildCacheKey(source, mi, quality);\ncurrentPlayingKey = key;\nconst c = getCachedUrl(key);\nif (c) {\nlog(' 💾 命中缓存 | ' + key);\nreturn Promise.resolve({ _url: c, _fromCache: true });\n}\nfor (const id in inflight) {\nif (inflight[id].key === key) {\nreturn inflight[id].promise.then(function (u) { return { _url: u, _fromCache: false }; });\n}\n}\nfor (let i = 0; i < pending.length; i++) {\nif (pending[i].key === key) {\nconst e = pending.splice(i, 1)[0];\nif (isPendingExpired(e)) { if (e.reject) e.reject(new Error('pending timeout')); break; }\nif (Object.keys(inflight).length >= INFLIGHT_MAX) evictOldestInflight(key);\nstartInflight(e);\nreturn e.promise.then(function (u) { return { _url: u, _fromCache: false }; });\n}\n}\ncleanupExpiredPending();\nlet rp, rf;\nconst promise = new Promise(function (res, rej) { rp = res; rf = rej; });\nconst entry = { id: key, key: key, source: source, musicInfo: mi, quality: quality, promise: promise, resolve: rp, reject: rf, ts: 0, pendingTs: 0 };\nif (Object.keys(inflight).length >= INFLIGHT_MAX) evictOldestInflight(key);\nstartInflight(entry);\nreturn promise.then(function (u) { return { _url: u, _fromCache: false }; });\n}\nasync function ikun_common(mi, source, q, useKey) {\nconst id = idOf(mi, source);\nconst headers = { 'User-Agent': 'lx-music-desktop/2.10.1' };\nif (useKey) headers['X-Api-Key'] = IKUN_KEY;\nconst r = await httpPost('https://c.wwwweb.top/music/url', { source: source, musicId: id, quality: q }, headers);\nif (!r || r.code !== 200) throw new Error('ikun获取URL失败');\nif (!isValidUrl(r.url)) throw new Error('ikun无URL');\nreturn httpsToHttp(r.url);\n}\nasync function tx_ikun(mi, q) { return ikun_common(mi, 'tx', q, true); }\nasync function wy_ikun(mi, q) { return ikun_common(mi, 'wy', q, false); }\nasync function wy_ikun_key(mi, q) { return ikun_common(mi, 'wy', q, true); }\nasync function kg_ikun(mi, q) { return ikun_common(mi, 'kg', q, true); }\nasync function kw_ikun(mi, q) { return ikun_common(mi, 'kw', q, true); }\nconst IKUN2_QUALITY = {\ntx: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],\nwy: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master', 'jymaster'],\nkg: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'master'],\nkw: ['128k', '320k', 'flac', 'flac24bit', 'hires'],\n};\nasync function ikun2_common(mi, source, q) {\nconst supported = IKUN2_QUALITY[source];\nif (!supported || supported.indexOf(q) < 0) throw new Error('ikun2不支持 ' + q);\nconst id = idOf(mi, source);\nif (!id) throw new Error('ikun2缺ID');\nconst r = await httpPost('https://c.wwwweb.top/music/url',\n{ source: source, musicId: id, quality: q },\n{ 'User-Agent': 'lx-music-desktop/2.10.1', 'X-Api-Key': IKUN_KEY2 });\nif (!r || r.code !== 200) throw new Error('ikun2获取URL失败');\nif (!isValidUrl(r.url)) throw new Error('ikun2无URL');\nreturn httpsToHttp(r.url);\n}\nasync function tx_ikun2(mi, q) { return ikun2_common(mi, 'tx', q); }\nasync function wy_ikun2(mi, q) { return ikun2_common(mi, 'wy', q); }\nasync function kg_ikun2(mi, q) { return ikun2_common(mi, 'kg', q); }\nasync function kw_ikun2(mi, q) { return ikun2_common(mi, 'kw', q); }\nasync function tx_anime(mi, q) {\nconst mid = idOf(mi, 'tx');\nif (!mid) throw new Error('anime缺mid');\nconst map = { '128k': '128k', '320k': '192k', 'flac': 'flac', 'master': 'master', 'atmos': '320k' };\nconst r = await httpPost('https://animemusic.bzxhkj.com/v1/index.php/music/url?key=', { source: 'tx', musicId: mid, quality: map[q] || q }, { 'User-Agent': 'lx-music-desktop/2.10.1', 'X-Api-Key': '' });\nif (!r || r.code !== 200) throw new Error('anime获取URL失败');\nif (!isValidUrl(r.url)) throw new Error('anime无URL');\nreturn httpsToHttp(r.url);\n}\nasync function wy_anime(mi, q) {\nconst id = idOf(mi, 'wy');\nif (!id) throw new Error('anime缺id');\nconst map = { '128k': '128k' };\nconst r = await httpPost('https://animemusic.bzxhkj.com/v1/index.php/music/url?key=', { source: 'wy', musicId: id, quality: map[q] || q }, { 'User-Agent': 'lx-music-desktop/2.10.1', 'X-Api-Key': '' });\nif (!r || r.code !== 200) throw new Error('anime获取URL失败');\nif (!isValidUrl(r.url)) throw new Error('anime无URL');\nreturn httpsToHttp(r.url);\n}\nasync function kg_anime(mi, q) {\nconst hash = idOf(mi, 'kg');\nif (!hash) throw new Error('anime缺hash');\nconst map = { '128k': '128k', '320k': '320k', 'flac': 'flac', 'master': 'master' };\nconst r = await httpPost('https://animemusic.bzxhkj.com/v1/index.php/music/url?key=', { source: 'kg', musicId: hash, quality: map[q] || q }, { 'User-Agent': 'lx-music-desktop/2.10.1', 'X-Api-Key': '' });\nif (!r || r.code !== 200) throw new Error('anime获取URL失败');\nif (!isValidUrl(r.url)) throw new Error('anime无URL');\nreturn httpsToHttp(r.url);\n}\nasync function kw_anime(mi, q) {\nconst rid = idOf(mi, 'kw');\nif (!rid) throw new Error('anime缺rid');\nconst map = { '128k': '128k', '320k': '192k', 'flac': 'flac' };\nconst r = await httpPost('https://animemusic.bzxhkj.com/v1/index.php/music/url?key=', { source: 'kw', musicId: rid, quality: map[q] || q }, { 'User-Agent': 'lx-music-desktop/2.10.1', 'X-Api-Key': '' });\nif (!r || r.code !== 200) throw new Error('anime获取URL失败');\nif (!isValidUrl(r.url)) throw new Error('anime无URL');\nreturn httpsToHttp(r.url);\n}\nasync function qq_cy(mi, q) {\nconst mid = idOf(mi, 'tx');\nif (isNoSource('tx_cy', mid)) throw new Error('迟言已标记无源');\nconst map = { '128k': 'm4a', '320k': '320k', 'flac': 'flac', 'flac24bit': 'flac' };\nconst r = await httpGet('https://cyapi.top/API/qq_music.php', { apikey: XINGCHEN_KEY, type: 'json', mid: mid, quality: map[q] || '320k' });\nif (!r || !isValidUrl(r.url)) {\nmarkNoSource('tx_cy', mid);\nthrow new Error('迟言无URL');\n}\nif (!/stream\\.qqmusic\\.qq\\.com/i.test(r.url)) {\nmarkNoSource('tx_cy', mid);\nthrow new Error('迟言假链接');\n}\nreturn httpsToHttp(r.url);\n}\nasync function qq_xhs(mi) {\nconst mid = idOf(mi, 'tx');\nconst r = await httpGet('https://api.xunhuisi.store/API/QQMusic/Song.php', { id: mid, quality: 'high', type: 'json' });\nif (!r || !isValidUrl(r.music_url)) throw new Error('巡回寺无URL');\nreturn httpsToHttp(r.music_url);\n}\nasync function qq_hyw(mi, q) {\nconst mid = idOf(mi, 'tx');\nconst r = await httpGet('http://103.79.184.97/api/music/url', { source: 'tx', songId: mid, quality: q, key: HYW_KEY }, { 'User-Agent': 'Mozilla/5.0', 'X-Card-Key': HYW_KEY });\nconst u = pickField(r, ['url', 'data.url']);\nif (!u) throw new Error('HYW无URL');\nreturn u;\n}\nasync function qq_tang(mi, q) {\nconst mid = idOf(mi, 'tx');\nconst r = await httpGet('https://tang.api.s01s.cn/music_open_api.php', { mid: mid });\nif (!r || typeof r !== 'object') throw new Error('tang无响应');\nconst map = {\n'master': 'song_play_url_sq',\n'jymaster': 'song_play_url_sq',\n'atmos_plus': 'song_play_url_pq',\n'atmos': 'song_play_url_pq',\n'jyeffect': 'song_play_url_pq',\n'sky': 'song_play_url_pq',\n'flac24bit': 'song_play_url_sq',\n'hires': 'song_play_url_sq',\n'flac': 'song_play_url_sq',\n'320k': 'song_play_url_hq',\n'128k': 'song_play_url_standard'\n};\nconst field = map.hasOwnProperty(q) ? map[q] : 'song_play_url_sq';\nif (r[field] && typeof r[field] === 'string' && r[field].trim()) {\nreturn httpsToHttp(r[field].trim());\n}\nthrow new Error('tang无 ' + q + ' 链接');\n}\nasync function qq_ht(mi, q) {\nconst mid = idOf(mi, 'tx');\nconst map = { master: 'jymaster', atmos_plus: '2999', atmos: 'jyeffect', flac: 'lossless', flac24bit: 'lossless', '320k': 'exhigh', '128k': 'standard' };\nconst r = await httpPost('https://musicserver.haitangw.cc/v1/music/resolve-url', { source: 'tx', rid: mid, level: map[q] || 'exhigh' }, { 'User-Agent': 'Mozilla/5.0' });\nconst u = pickField(r, ['data.url']);\nif (!u) throw new Error('长青海棠无URL');\nreturn u;\n}\nasync function qq_nki(mi) {\nconst mid = idOf(mi, 'tx');\nconst kw = (mi && mi.title) || mid;\nconst r = await httpGet('https://api.nki.pw/API/music_open_api.php', { apikey: NKI_KEY, msg: kw, mid: mid, n: 1, json: 1 });\nconst u = pickField(r, ['song_play_url_sq','song_play_url_pq','song_play_url_hq','song_play_url_standard','song_play_url_fq']);\nif (!u) throw new Error('西瓜糖无URL');\nreturn u;\n}\nasync function qq_yx(mi, q) {\nconst title = (mi && (mi.title || mi.name)) || '';\nif (!title) throw new Error('云汐缺歌名');\nconst wantMid = idOf(mi, 'tx');\nconst singer = (mi && (mi.artist || mi.singer)) || '';\nconst mainSinger = singer.split(/[\\/&、,，]/)[0].trim();\nconst kw = mainSinger ? (title + ' ' + mainSinger) : title;\nconst map = {\n'128k': '1', '192k': '1', '320k': '1',\n'flac': '4', 'flac24bit': '4',\n'master': '5', 'jymaster': '5', 'hires': '5',\n'atmos_plus': '7', 'atmos': '1'\n};\nconst type = map[q] || '1';\nlog(' [yx] ▶ 云汐双路并发 | 目标 mid=' + wantMid + ' | kw=\"' + kw + '\" | type=' + type);\nconst pFast = httpGet('https://a.aa.cab/qq.music', {\nmsg: kw, num: 1, n: 1, type: type, html: 'true'\n}).catch(e => { throw new Error('极速失败: ' + e.message); });\nconst pList = httpGet('https://a.aa.cab/qq.music', {\nmsg: kw, num: 10, type: type, html: 'true'\n}).catch(e => { throw new Error('列表失败: ' + e.message); });\nfunction isMatch(item) {\nif (!item) return false;\nconst rTitle = String(item.song || '').trim().toLowerCase();\nconst rSinger = String(item.singer || '').trim().toLowerCase();\nconst wTitle = title.trim().toLowerCase();\nconst wSinger = mainSinger.toLowerCase();\nconst titleMatch = (rTitle === wTitle);\nconst singerMatch = !wSinger || rSinger.indexOf(wSinger) >= 0 || wSinger.indexOf(rSinger) >= 0;\nreturn titleMatch && singerMatch;\n}\nlet fallbackUrl = null;\ntry {\nconst r1 = await pFast;\nconst item = r1 && r1.data && (Array.isArray(r1.data) ? r1.data[0] : r1.data);\nif (item) {\nconst u = pickField(r1, ['data.music', 'data.data.music', 'music', 'playUrl', 'url', 'data.url']);\nif (u) fallbackUrl = u;\nif (isMatch(item)) {\nlog(' [yx] 🎯 极速命中 | ' + item.song + ' - ' + item.singer);\nif (fallbackUrl) return fallbackUrl;\n}\n}\n} catch (e) { log(' [yx] ⚠️ 极速错误: ' + e.message); }\nlet list = [];\ntry {\nconst r2 = await pList;\nif (r2 && Array.isArray(r2.data)) list = r2.data;\nelse if (r2 && r2.data && r2.data.mid) list = [r2.data];\nelse if (r2 && Array.isArray(r2.data.list)) list = r2.data.list;\n} catch (e) { log(' [yx] ⚠️ 列表错误: ' + e.message); }\nlet hit = null;\nif (list.length > 0) {\nif (wantMid) {\nfor (let i = 0; i < list.length; i++) {\nif (String(list[i].mid) === String(wantMid)) {\nhit = list[i];\nlog(' [yx] 🎯 列表命中 MID | n=' + hit.num);\nbreak;\n}\n}\n}\nif (!hit) {\nfor (let i = 0; i < list.length; i++) {\nif (isMatch(list[i])) {\nhit = list[i];\nlog(' [yx] 🎯 列表模糊命中 | ' + hit.song + ' | n=' + hit.num);\nbreak;\n}\n}\n}\nif (!hit) {\nhit = list[0];\nlog(' [yx] ⚠️ 强行兜底取第 1 首 | ' + hit.song + ' | n=' + hit.num);\n}\n}\nif (hit) {\ntry {\nconst targetNum = hit.num;\nconst r3 = await httpGet('https://a.aa.cab/qq.music', {\nmsg: kw, num: targetNum, n: targetNum, type: type, html: 'true'\n});\nconst u = pickField(r3, ['data.music', 'data.data.music', 'music', 'playUrl', 'url', 'data.url']);\nif (u) {\nlog(' [yx] ✅ 列表取链成功 (num=' + targetNum + ', n=' + targetNum + ')');\nreturn u;\n}\n} catch (e) { log(' [yx] ⚠️ 列表取链失败: ' + e.message); }\n}\nif (fallbackUrl) {\nlog(' [yx] 🚑 兜底使用极速备用链接');\nreturn fallbackUrl;\n}\nthrow new Error('云汐彻底无源');\n}\nasync function qq_zddyr(mi, q) {\nconst mid = idOf(mi, 'tx');\nconst map = { master: 'master', hires: 'hires', flac: 'flac', '320k': '320k', '128k': '128k' };\nconst quality = map[q] || '320k';\nconst token = await xhGetTk();\nconst r = await httpGet('https://yy.zddyr.top/lx/api/',\n{ source: 'tx', songmid: mid, quality: quality },\n{ 'X-Token': token, 'X-Client': 'XingChenMusicSource/v3.2.17 (Android)', 'User-Agent': 'lx-music' });\nconst u = pickField(r, ['url', 'data.url']);\nif (!u) throw new Error('星尘(tx)无URL: ' + ((r && r.msg) || ''));\nreturn u;\n}\nasync function tx_ly(mi, q) {\nconst mid = idOf(mi, 'tx');\nconst map = { '128k': '4', '320k': '8', flac: '10', flac24bit: '16', hires: '16', atmos: '12', master: '16' };\nconst quality = map[q] || '8';\nconst url = `https://api.vkeys.cn/v2/music/tencent/geturl?mid=${mid}&quality=${quality}`;\nconst r = await httpGet(url);\nif (!r || r.code !== 200 || !r.data || !r.data.url) {\nthrow new Error('落月无URL');\n}\nconst qualityStr = r.data.quality || '';\nif (qualityStr.indexOf('试听') >= 0) {\nthrow new Error('落月返回了试听片段');\n}\nreturn httpsToHttp(r.data.url);\n}\nasync function wy_cy(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\nmaster: 'jymaster',\njymaster: 'jymaster',\natmos: 'hires',\natmos_plus: 'lossless',\nsky: 'lossless',\njyeffect: 'lossless',\nhires: 'hires',\nflac24bit: 'hires',\nflac: 'lossless',\n'320k': 'exhigh',\n'128k': 'standard'\n};\nconst r = await httpGet('https://www.cunyuapi.top/163music_play', { id: id, quality: map[q] || 'exhigh', api_token: CUNYU_TOKEN });\nconst u = r && r.song_file_url;\nif (!isValidUrl(u)) throw new Error('存雨无URL');\nreturn httpsToHttp(u);\n}\nasync function wy_xt(mi, q) {\nconst id = idOf(mi, 'wy');\nif (!id || !/^\\d+$/.test(id)) throw new Error('xt: 缺少有效数字 ID');\nconst map = {\n'128k': 1,\n'320k': 2,\n'flac': 3,\n'flac24bit': 4,\n'hires': 4,\n'atmos': 5,\n'atmos_plus': 5,\n'master': 7,\n'jymaster': 7\n};\nconst yz = map[q] || 7;\nconst url = `https://api.s0o1.com/API/wyy_music/?id=${id}&yz=${yz}`;\nconst res = await httpGet(url);\nif (!res || !res.data || !res.data.url) {\nthrow new Error('xt 接口未返回 URL');\n}\nreturn res.data.url.replace(/^https:\\/\\//i, 'http://');\n}\nasync function wy_xtv2(mi, q) {\nconst id = idOf(mi, 'wy');\nif (!id || !/^\\d+$/.test(id)) throw new Error('xtv2: 缺少有效数字 ID');\nconst map = {\n'128k': 'standard',\n'320k': 'exhigh',\n'flac': 'lossless',\n'flac24bit': 'hires',\n'hires': 'hires',\n'atmos': 'jyeffect',\n'atmos_plus': 'jyeffect',\n'master': 'jymaster',\n'jymaster': 'jymaster'\n};\nconst level = map[q] || 'lossless';\nconst url = `https://api.s0o1.com/API/wyy_v2/?action=song&url=${id}&level=${level}&type=json`;\nconst res = await httpGet(url);\nif (!res || res.status !== 200 || !res.data || !res.data.url) {\nthrow new Error('xtv2 接口未返回 URL');\n}\nreturn res.data.url.replace(/^https:\\/\\//i, 'http://');\n}\nasync function wy_nx(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\nmaster: 'jymaster',\njymaster: 'jymaster',\natmos: 'jyeffect',\natmos_plus: 'lossless',\nsky: 'lossless',\njyeffect: 'lossless',\nhires: 'hires',\nflac24bit: 'hires',\nflac: 'lossless',\n'320k': 'exhigh',\n'128k': 'standard'\n};\nconst r = await httpGet('https://mcp.nianxinxz.com/share/ceshi/wy.php', { id: id, level: map[q] || 'exhigh' });\nif (!r || r.code !== 200) throw new Error('念心无数据');\nif (!isValidUrl(r.url)) throw new Error('念心无URL');\nreturn httpsToHttp(r.url);\n}\nasync function wy_cy2(mi, q) {\nconst id = idOf(mi, 'wy');\nif (!id) throw new Error('迟言缺ID');\nconst songName = (mi && (mi.title || mi.name)) || '';\nconst singerName = (mi && (mi.artist || mi.singer)) || '';\nconst msg = `${songName} ${singerName}`.trim();\nif (!msg) throw new Error('迟言缺搜索词');\nconst searchData = await httpGet('https://cyapi.top/API/netease.php', {\napikey: XINGCHEN_KEY, msg: msg, type: 'json'\n});\nconst list = searchData && searchData.list ? searchData.list : [];\nif (!list.length) throw new Error('迟言搜索无结果');\nlet targetN = 1;\nlet idIndex = list.findIndex(item => String(item.id) === String(id));\nif (idIndex !== -1) {\ntargetN = idIndex + 1;\n} else {\nfor (let i = 0; i < list.length; i++) {\nif ((list[i].name || '').includes(songName) && (list[i].artists || '').includes(singerName)) {\ntargetN = i + 1; break;\n}\n}\n}\nconst data = await httpGet('https://cyapi.top/API/netease.php', {\napikey: XINGCHEN_KEY, msg: msg, n: String(targetN), type: 'json'\n});\nif (!data || !isValidUrl(data.url)) {\nthrow new Error('迟言无URL');\n}\nreturn httpsToHttp(data.url);\n}\nasync function wy_ht(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\nmaster: 'jymaster',\njymaster: 'jymaster',\natmos: 'jyeffect',\natmos_plus: 'lossless',\nsky: 'lossless',\njyeffect: 'lossless',\nhires: 'hires',\nflac24bit: 'hires',\nflac: 'lossless',\n'320k': 'exhigh',\n'128k': 'standard'\n};\nconst r = await httpPost('https://musicserver.haitangw.cc/v1/music/resolve-url', { source: 'wy', rid: id, level: map[q] || 'exhigh' }, { 'User-Agent': 'Mozilla/5.0' });\nconst u = pickField(r, ['data.url']);\nif (!u) throw new Error('长青海棠无URL');\nreturn u;\n}\nasync function wy_ht2(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\n'master': 'jymaster',\n'jymaster': 'jymaster',\n'atmos': 'sky',\n'atmos_plus': 'lossless',\n'sky': 'sky',\n'jyeffect': 'jyeffect',\n'hires': 'hires',\n'flac24bit': 'hires',\n'flac': 'lossless',\n'320k': 'exhigh',\n'128k': 'standard'\n};\nconst level = map[q];\nif (!level) throw new Error('海棠(net)不支持 ' + q);\nconst r = await httpGet('https://musicapi.haitangw.net/music/wy_song_kw.php',\n{ type: 'json', id: id, level: level });\nconst u = r?.data?.url;\nif (!isValidUrl(u)) throw new Error('海棠(net)无URL');\nreturn httpsToHttp(u);\n}\nasync function wy_ht3(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\n'master': 'jymaster',\n'jymaster': 'jymaster',\n'atmos': 'sky',\n'atmos_plus': 'lossless',\n'sky': 'sky',\n'jyeffect': 'jyeffect',\n'hires': 'hires',\n'flac24bit': 'hires',\n'flac': 'lossless',\n'320k': 'exhigh',\n'128k': 'standard'\n};\nconst level = map[q];\nif (!level) throw new Error('海棠(cc)不支持 ' + q);\nconst r = await httpGet('https://music.haitangw.cc/music/wy_song_kw.php',\n{ type: 'json', id: id, level: level });\nconst u = r?.data?.url;\nif (!isValidUrl(u)) throw new Error('海棠(cc)无URL');\nreturn httpsToHttp(u);\n}\nasync function wy_hyw(mi, q) {\nconst id = idOf(mi, 'wy');\nconst r = await httpGet('http://103.79.184.97/api/music/url', { platform: 'wy', songId: id, quality: q, key: HYW_KEY }, { 'User-Agent': 'lx-music-mobile/2.0.0', 'X-Card-Key': HYW_KEY });\nconst u = pickField(r, ['url', 'data.url', 'data']);\nif (!u) throw new Error('HYW无URL');\nreturn u;\n}\nasync function wy_zddyr(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = { hires: 'hires', flac: 'flac', '320k': '320k', '128k': '128k' };\nconst quality = map[q];\nif (!quality) throw new Error('星尘(wy)不支持 ' + q);\nconst token = await xhGetTk();\nconst r = await httpGet('https://yy.zddyr.top/lx/api/',\n{ source: 'wy', songmid: id, quality: quality },\n{ 'X-Token': token, 'X-Client': 'XingChenMusicSource/v3.2.17 (Android)', 'User-Agent': 'lx-music' });\nconst u = pickField(r, ['url', 'data.url']);\nif (!u) throw new Error('星尘(wy)无URL');\nreturn u;\n}\nasync function wy_qgg(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires' };\nconst level = map[q];\nif (!level) throw new Error('芩鬼鬼不支持 ' + q);\nconst r = await httpGet('https://api.cenguigui.cn/api/netease/music_v1.php',\n{ id: id, type: 'json', level: level });\nconst u = pickField(r, ['data.url']);\nif (!u) throw new Error('芩鬼鬼无URL');\nreturn u;\n}\nasync function wy_nanorocky(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\n'128k': '128', '320k': '320', flac: '999', flac24bit: '999',\nhires: '1999', atmos: '2999', master: '9999'\n};\nconst br = map[q] || '320';\nconst url = `https://metingapi.nanorocky.top/?server=netease&type=url&br=${br}&id=${id}`;\nreturn new Promise((resolve, reject) => {\nhttpRequest(url, {\nmethod: 'GET', timeout: 8000,\nheaders: { 'Range': 'bytes=0-10', 'User-Agent': 'Mozilla/5.0' }\n}, (err, res) => {\nif (err) return resolve(url);\nif (res.statusCode === 200 || res.statusCode === 206) return resolve(url);\nreject(new Error('nanorocky状态码异常: ' + res.statusCode));\n});\n});\n}\nasync function wy_bugpk(mi, q) {\nconst id = idOf(mi, 'wy');\nconst map = {\nmaster: 'jymaster',\natmos: 'sky',\nhires: 'hires',\nflac24bit: 'lossless',\nflac: 'lossless',\n'320k': 'exhigh',\n'128k': 'standard'\n};\nconst level = map[q] || 'standard';\nconst res = await httpRequest(`https://api.bugpk.com/api/163_music?type=json&ids=${id}&level=${level}`, {\nmethod: 'GET',\ntimeout: 15000\n});\nif (res.body && res.body.status === 200 && res.body.url) {\nreturn httpsToHttp(res.body.url);\n}\nthrow new Error('BugPk无有效URL');\n}\nasync function wy_gdstudio(mi, q) {\nconst id = idOf(mi, 'wy');\nif (!id) throw new Error('gdstudio缺ID');\nconst map = {\n'128k': 128,\n'320k': 320,\nflac: 1411,\n};\nconst br = map[q] || 1411;\nconst base = {\nuse_xbridge3: 'true', loader_name: 'forest', need_sec_link: '1',\nsec_link_scene: 'im', theme: 'light',\ntypes: 'url', source: 'netease', id: id\n};\nconst API = 'https://music-api.gdstudio.xyz/api.php';\nasync function call(b) {\nconst r = await httpGet(API, Object.assign({ br: b }, base));\nif (!r || !isValidUrl(r.url)) throw new Error('gdstudio无URL');\nreturn r.url;\n}\ntry { return await call(br); } catch (e) {\nawait new Promise(function (res) { setTimeout(res, 1200); });\ntry { return await call(br); } catch (e2) {\nif (br !== 320) { try { return await call(320); } catch (e3) {} }\nif (br !== 128) { try { return await call(128); } catch (e4) {} }\nthrow new Error('gdstudio失败');\n}\n}\n}\nasync function kg_ht(mi, q) {\nconst hash = idOf(mi, 'kg');\nconst map = { master: 'master', jymaster: 'jymaster', hires: 'hires', atmos: 'atmos', flac24bit: 'flac24bit', flac: 'lossless', '320k': '320k', '128k': '128k' };\nconst level = map[q] || '320k';\nconst r = await httpPost('https://musicserver.haitangw.cc/v1/music/resolve-url',\n{ source: 'kg', rid: hash, level: level },\n{ 'User-Agent': 'Mozilla/5.0' });\nconst u = pickField(r, ['data.url']);\nif (!u) throw new Error('长青海棠无URL');\nreturn u;\n}\nasync function kg_zddyr(mi, q) {\nconst hash = idOf(mi, 'kg');\nconst map = { master: 'master', hires: 'hires', flac24bit: 'hires', flac: 'flac', '320k': '320k', '128k': '128k' };\nconst quality = map[q] || '320k';\nconst token = await xhGetTk();\nconst r = await httpGet('https://yy.zddyr.top/lx/api/',\n{ source: 'kg', mainHash: hash, quality: quality },\n{ 'X-Token': token, 'X-Client': 'XingChenMusicSource/v3.2.17 (Android)', 'User-Agent': 'lx-music' });\nif (!r || !isValidUrl(r.url)) throw new Error('星尘无URL');\nreturn httpsToHttp(r.url);\n}\nasync function kg_hyw(mi, q) {\nconst hash = idOf(mi, 'kg');\nconst map = { master: 'master', hires: 'hires', flac24bit: 'hires', flac: 'flac', '320k': '320k', '128k': '128k' };\nconst quality = map[q] || '320k';\nconst url = 'http://103.79.184.97/api/music/url?source=kg&songId=' + encodeURIComponent(hash) + '&quality=' + encodeURIComponent(quality) + '&key=' + encodeURIComponent(HYW_KEY);\nconst res = await httpRequest(url, { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0', 'X-Card-Key': HYW_KEY }, timeout: 3000 });\nconst u = pickField(res.body, ['url', 'data.url']);\nif (!u) throw new Error('HYW无URL');\nreturn u;\n}\nasync function sync_kw(mi, q) {\nif (mi.source === 'kw') throw new Error('同平台无需兜底');\nawait new Promise(resolve => setTimeout(resolve, KW_FALLBACK_DELAY));\nif (mi.__is_resolved) throw new Error('静默退出');\nlet expectedDuration = 0;\nif (mi.interval) {\nif (typeof mi.interval === 'string' && mi.interval.indexOf(':') > -1) {\nconst parts = mi.interval.split(':');\nif (parts.length === 2) expectedDuration = (parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10)) * 1000;\n} else {\nexpectedDuration = Number(mi.interval || 0);\nif (expectedDuration > 0 && expectedDuration < 10000) expectedDuration *= 1000;\n}\n}\nconst mainArtist = String(mi.artist || mi.singer || '').split(/[\\/&、,，]/)[0].trim();\nconst title = mi.title || mi.name || '';\nconst keywordArr = [];\nif (title && mainArtist) keywordArr.push(title + ' ' + mainArtist);\nif (title) keywordArr.push(title);\nlet list = [];\nfor (const keyword of keywordArr) {\nconst url = 'http://search.kuwo.cn/r.s?client=kt&all=' + encodeURIComponent(keyword) +\n'&pn=0&rn=30&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1' +\n'&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012' +\n'&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1&_=' + Date.now();\ntry {\nlet res = await httpGet(url, null, { 'User-Agent': 'Mozilla/5.0' });\nif (typeof res === 'string') {\nlet s = res.trim();\nif (s.charAt(0) === '(') s = s.slice(1);\nif (s.charAt(s.length - 1) === ')') s = s.slice(0, -1);\ntry { res = JSON.parse(s); } catch (e) { try { res = JSON.parse(s.replace(/'/g, '\"')); } catch (e2) {} } } if (res && res.abslist && res.abslist.length > 0) { list = res.abslist; break; } } catch(e) {} } if (!list.length) throw new Error('搜索无结果'); let rid = ''; const stripHtml = (s) => String(s || '').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '').trim(); const wT = stripHtml(mi.title || mi.name || '').toLowerCase(); const wA = stripHtml(mainArtist).toLowerCase(); const wTNoSp = wT.replace(/\\s+/g, ''); const wANoSp = wA.replace(/\\s+/g, ''); let exactMatch = null, durationMatch = null; let closestDurationItem = null; let minDiff = Infinity; for (const o of list) { const curRid = o.MUSICRID ? String(o.MUSICRID).replace(/^MUSIC_/, '') : (o.DC_TARGETID || o.rid || ''); if (!curRid) continue; const rTitle = stripHtml(o.SONGNAME || o.NAME || '').toLowerCase(); const rArtist = stripHtml(o.ARTIST || o.FARTIST || '').toLowerCase(); const rDuration = Number(o.DURATION || 0) * 1000; const rTitleNoSp = rTitle.replace(/\\s+/g, ''); const rArtistNoSp = rArtist.replace(/\\s+/g, ''); if (expectedDuration && rDuration) { const diff = Math.abs(rDuration - expectedDuration); if (diff < minDiff) { minDiff = diff; closestDurationItem = { rid: curRid, duration: rDuration }; } } let titleOk = false; if (rTitle === wT || rTitle.indexOf(wT) >= 0) { titleOk = true; } else if (rTitleNoSp === wTNoSp || rTitleNoSp.indexOf(wTNoSp) >= 0) { titleOk = true; } else if (wTNoSp.indexOf(rTitleNoSp) >= 0) { if (rTitleNoSp.length >= 2 && rTitleNoSp.length >= wTNoSp.length * 0.5) { titleOk = true; } } let artistOk = false; if (!wA || rArtist.indexOf(wA) >= 0 || wA.indexOf(rArtist) >= 0) { artistOk = true; } else if (wANoSp && (rArtistNoSp.indexOf(wANoSp) >= 0 || wANoSp.indexOf(rArtistNoSp) >= 0)) { artistOk = true; } if (titleOk && artistOk) { const item = { rid: curRid, duration: rDuration }; if (!exactMatch) exactMatch = item; if (expectedDuration && item.duration && Math.abs(item.duration - expectedDuration) < 5000) { durationMatch = item; break; } } } rid = (durationMatch || exactMatch)?.rid; const isLossless = STRICT_LEVELS.indexOf(q) >= 0; if (!rid && !isLossless) { if (closestDurationItem) { rid = closestDurationItem.rid; } else { const firstValid = list.find(o => o.MUSICRID || o.DC_TARGETID || o.rid); if (firstValid) { rid = firstValid.MUSICRID ? String(firstValid.MUSICRID).replace(/^MUSIC_/, '') : (firstValid.DC_TARGETID || firstValid.rid); } } } if (!rid) throw new Error('未匹配到合适音源'); if (mi.__is_resolved) throw new Error('静默退出'); const kwMi = Object.assign({}, mi, { rid: rid, songmid: rid, id: 'kw_' + rid }); return await kw_mobi(kwMi, q); } async function kw_mobi(mi, q) { const rid = idOf(mi, 'kw'); const map = { master: '20900kmflac', atmos_plus: '20501kmflac', atmos: '20201kmflac', hires: '2000kflac', flac24bit: '2000kflac', flac: '2000kflac', '320k': '320kmp3', '128k': '128kmp3' }; const r = await httpGet('http://nmobi.kuwo.cn/mobi.s', { f: 'web', user: 0, source: 'kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk', type: 'convert_url_with_sign', rid: rid, br: map[q] || '320kmp3' }, { 'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36' }); const u = pickField(r, ['data.url']); if (!u) throw new Error('酷我手机无URL'); return u; } async function kw_car(mi, q) { const rid = idOf(mi, 'kw'); const map = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac', flac24bit: '2000kflac', hires: '2000kflac' }; const r = await httpGet('http://mobi.kuwo.cn/mobi.s', { f: 'web', user: 0, source: 'kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk', type: 'convert_url_with_sign', br: map[q] || '320kmp3', sig: 0, rid: rid }, { 'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36' }); const u = pickField(r, ['data.url']); if (!u) throw new Error('酷我车机无URL'); return u; } async function kw_zx(mi, q) { const rid = idOf(mi, 'kw'); const map = { master: 'master', atmos_plus: 'atmos_plus', atmos: 'atmos' }; const level = map[q]; if (!level) throw new Error('酷我专线不支持 ' + q); return 'http://175.27.166.236:8928/kwstream?id=' + encodeURIComponent(rid) + '&level=' + encodeURIComponent(level) + '&stream=1'; } async function kw_ht(mi, q) { const rid = idOf(mi, 'kw'); const map = { master: 'master', atmos_plus: 'atmos_plus', atmos: 'atmos' }; const level = map[q]; if (!level) throw new Error('长青海棠(kw)不支持 ' + q); const r = await httpPost('https://musicserver.haitangw.cc/v1/music/resolve-url', { source: 'kw', rid: rid, level: level }, { 'User-Agent': 'Mozilla/5.0' }); const u = pickField(r, ['data.url']); if (!u) throw new Error('长青海棠(kw)无URL'); return u; } async function mg_wen(mi, q) { const map = { '128k': 'PQ', '320k': 'HQ', flac: 'SQ', flac24bit: 'SQ', hires: 'SQ', master: 'SQ', atmos: 'SQ', atmos_plus: 'SQ' }; const quality = map[q] || 'HQ'; const realId = await miguInternalId(mi); const r = await httpGet('http://101.200.224.166/musicfree/index.php', { key: MIGU_KEY, action: 'musicSource', id: realId, quality: quality }); if (!r || !isValidUrl(r.url)) throw new Error('温部署无URL'); return httpsToHttp(r.url); } async function mg_sy(mi, q) { const rawTitle = (mi && (mi.title || mi.name)) || ''; const rawArtist = (mi && (mi.artist || mi.singer)) || ''; const title = String(rawTitle) .replace(/[（(][^）)]*[）)]/g, '') .replace(/[-—]\\s*/g, ' ') .replace(/\\s+/g, ' ') .trim(); const kw = [title, rawArtist].filter(Boolean).join(' ').trim(); const map = { '128k': 'PQ', '320k': 'HQ', flac: 'SQ', flac24bit: 'ZQ24', hires: 'ZQ24', master: 'ZQ32', atmos: 'ZQ24', atmos_plus: 'ZQ32', }; const br = map[q] || 'HQ'; if (!kw) throw new Error('星尘溯音缺关键词(' + br + ')'); const r = await httpGet('https://oiapi.net/api/MiGu_Music', { msg: kw, br: br, n: 1 }); if (!r || r.code !== 1 || !r.data || !r.data.url) { throw new Error('星尘溯音无URL(' + br + ') code=' + (r && r.code) + ' kw=\"' + kw + '\"'); } return r.data.url; } async function mg_zddyr(mi, q) { const map = { '128k': '128k', '320k': '320k', flac: 'flac', flac24bit: 'flac', hires: 'flac' }; const quality = map[q] || '320k'; const realId = await miguInternalId(mi); const token = await xhGetTk(); const name = (mi && (mi.title || mi.name)) || ''; const singer = (mi && (mi.artist || mi.singer)) || ''; const url = 'https://yy.zddyr.top/lx/api/?source=migu' + '&name=' + encodeURIComponent(name) + '&singer=' + encodeURIComponent(singer) + '&songmid=' + encodeURIComponent(realId) + '&quality=' + encodeURIComponent(quality); const r = await httpGet(url, null, { 'X-Token': token, 'X-Client': 'XingChenMusicSource/v3.2.17 (Android)', 'User-Agent': 'lx-music', }); if (!r || !isValidUrl(r.url)) throw new Error('星尘无URL'); return httpsToHttp(r.url); } async function mg_zddyr2(mi, q) { const map = { '128k': '128k', '320k': '320k', flac: 'flac', flac24bit: 'flac', hires: 'flac' }; const quality = map[q] || '320k'; const realId = await miguInternalId(mi); const url = 'https://yy.zddyr.top/lx/api/?source=migu' + '&songmid=' + encodeURIComponent(realId) + '&quality=' + encodeURIComponent(quality); const r = await httpGet(url); if (!r || !isValidUrl(r.url)) throw new Error('星尘2无URL'); return httpsToHttp(r.url); } async function serialTry(candidates, mi, q, platform, action, totalTimeoutMs) { if (candidates.length === 0) throw new Error('无候选源'); const startTs = Date.now(); const isLossless = STRICT_LEVELS.indexOf(q) >= 0; const expSize = isLossless ? expectedSize(mi, q) : 0; return new Promise(function (resolve, reject) { let done = false; let activeCount = 0; let firedCount = 0; const totalCount = candidates.length; const errors = []; const timers = []; timers.push(setTimeout(function () { if (done) return; done = true; clearTimers(); reject(new Error(platform + (action === 'download' ? '严格模式' : '播放') + '全部失败: ' + errors.join(' | '))); }, totalTimeoutMs)); function clearTimers() { for (let i = 0; i < timers.length; i++) clearTimeout(timers[i]); timers.length = 0; } function recordFail(cand, reason) { if (done) return; errors.push(cand.sid + ':' + reason); recFail(action, scoreKey(cand.sid, q)); } function checkAllFailed() { if (!done && firedCount === totalCount && activeCount === 0) { done = true; clearTimers(); reject(new Error(platform + (action === 'download' ? '严格模式' : '播放') + '全部失败: ' + errors.join(' | '))); } } function fireAll() { if (done) return; for (let i = 0; i < candidates.length; i++) { const cand = candidates[i]; timers.push(setTimeout(function () { if (done) { firedCount++; checkAllFailed(); return; } firedCount++; activeCount++; handleCandidate(cand).finally(() => { activeCount--; checkAllFailed(); }); }, i * SOURCE_STEP_GAP)); } } async function handleCandidate(cand) { const elapsed = Date.now() - startTs; const left = totalTimeoutMs - elapsed; if (left <= 800) { recordFail(cand, '总超时'); return; } const perTimeout = left; if (!done) log(' 🔄 [' + cand.sid + '] 尝试 | ' + q + ' | 剩余总超时 ' + perTimeout + 'ms'); const t0 = Date.now(); let url; try { url = await Promise.race([ cand.fn(mi, q), new Promise(function (_, rej) { setTimeout(function () { rej(new Error('总超时')); }, perTimeout); }), ]); } catch (e) { if (done) return; recordFail(cand, e.message); log(' ❌ [' + cand.sid + '] 失败 | ' + e.message); return; } if (done) return; if (!isValidUrl(url)) { recordFail(cand, '无效URL'); log(' ❌ [' + cand.sid + '] 无效URL'); return; } let isMiguFixed = false; if (platform === 'mg' && ENABLE_MIGU_MAGIC) { const rules = MIGU_REVERSE_RULES[q] || []; if (rules.length > 0) { let decoded = decodeURIComponent(url); for (let i = 0; i < rules.length; i++) { const rule = rules[i]; if (rule.re.test(decoded)) { decoded = decoded.replace(rule.re, rule.to); decoded = decoded.replace(/\\.(mp3|m4a|flac|wav)(?=\\?|$)/i, rule.ext); url = encodeURI(decoded); isMiguFixed = true; log(` 🔄 [${cand.sid}] 反推命中: ${q}`); break; } } } } if (STRICT_HOST && !hostOk(url, platform)) { recordFail(cand, '串台'); log(' ❌ [' + cand.sid + '] 串台 | ' + url.slice(0, 80)); return; } if (STRICT_SUFFIX && !suffixOk(url, q)) { recordFail(cand, '格式不符'); let suffix = 'unknown'; const lowUrl = url.toLowerCase(); if (lowUrl.includes('.mflac')) suffix = 'mflac'; else if (lowUrl.includes('mgg')) suffix = 'mgg'; else if (lowUrl.includes('.mp3')) suffix = 'mp3'; else if (lowUrl.includes('.m4a')) suffix = 'm4a'; else if (lowUrl.includes('m800')) suffix = 'm800'; else { const match = lowUrl.match(/\\.([a-z0-9]+)(?:\\?|$)/); if (match) suffix = match[1]; } log(' 🚫 [' + cand.sid + '] 格式不符 ' + q + ' → ' + suffix); return; } const trialFeature = isTrialUrl(url); if (trialFeature) { recordFail(cand, trialFeature); log(' 🚫 [' + cand.sid + '] 拦截: ' + trialFeature + ' → ' + url.slice(0, 80)); return; } if (ENABLE_SIZE_CHECK && isLossless) { let finalProbe = await probeUrl(url); if (finalProbe.size === 0) { recordFail(cand, '测不出体积'); if (LOG_SIZE_CHECK) log(' 📉 [' + cand.sid + '] 测不出体积 判定为假货/外链 直接踢掉'); return; } if (expSize > 0) { const actualMB = finalProbe.size / 1048576; const expMB = expSize / 1048576; const minRule1 = Math.max(0, expMB - 5); const maxRule1 = expMB + 5; const baseTen = Math.floor(expMB / 10) * 10; const minRule2 = baseTen === 0 ? 0 : baseTen; const maxRule2 = baseTen + 10; const minMB = Math.min(minRule1, minRule2); const maxMB = Math.max(maxRule1, maxRule2); if (actualMB < minMB || actualMB > maxMB) { recordFail(cand, '体积不符'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 体积异常 | 实际: ' + actualMB.toFixed(1) + 'MB | 预期: ' + expMB.toFixed(1) + 'MB | 合法区间: ' + minMB.toFixed(1) + '~' + maxMB.toFixed(1) + 'MB | 直接踢掉'); return; } else { if (LOG_SIZE_CHECK) log(' 🎯 [' + cand.sid + '] 体积通过 | 实际: ' + actualMB.toFixed(1) + 'MB | 落在 ' + minMB.toFixed(1) + '~' + maxMB.toFixed(1) + 'MB'); } } else { const actualMB = finalProbe.size / 1048576; const lowUrl = url.toLowerCase(); let isInvalid = false; if (q === 'atmos' || q === 'atmos_plus') { if (lowUrl.includes('.mp3')) { recordFail(cand, '假全景声(MP3)'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 体积校验失败: 请求全景声却返回了 MP3'); isInvalid = true; } else if (actualMB < 5) { recordFail(cand, '体积过小(盲测)'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 未知预期体积 但实际只有 ' + actualMB.toFixed(1) + 'MB 直接踢掉'); isInvalid = true; } else if (actualMB > 250) { recordFail(cand, '体积过大(盲测)'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 未知预期体积 但实际高达 ' + actualMB.toFixed(1) + 'MB 直接踢掉'); isInvalid = true; } } else { if (lowUrl.includes('.mp3') || lowUrl.includes('.m4a')) { recordFail(cand, '假无损(MP3/M4A)'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 体积校验失败: 请求无损却返回了 MP3/M4A'); isInvalid = true; } else if (actualMB < 10) { recordFail(cand, '体积过小(盲测)'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 未知预期体积 但实际只有 ' + actualMB.toFixed(1) + 'MB 直接踢掉'); isInvalid = true; } else if (actualMB > 600) { recordFail(cand, '体积过大(盲测)'); if (LOG_SIZE_CHECK) log(' 🚫 [' + cand.sid + '] 未知预期体积 但实际高达 ' + actualMB.toFixed(1) + 'MB 直接踢掉'); isInvalid = true; } } if (isInvalid) return; if (LOG_SIZE_CHECK) log(' 🎯 [' + cand.sid + '] 盲测通过 | 实际: ' + actualMB.toFixed(1) + 'MB (未知预期)'); } } if (done) return; const ms = Date.now() - t0; recOk(action, scoreKey(cand.sid, q), ms); log(' ✅ [' + cand.sid + '] 成功 | ' + q + ' | ' + ms + 'ms | ' + url.slice(0, 120)); sidMap.set(String(url), cand.sid); done = true; mi.__is_resolved = true; clearTimers(); resolve(url); } fireAll(); }); } async function txGetUrl(mi, quality) { const isStrict = STRICT_LEVELS.indexOf(quality) >= 0; const q = isStrict ? quality : PLAY_LEVEL; const action = isStrict ? 'download' : 'play'; const FN_MAP = { tx_cy: qq_cy, tx_xhs: qq_xhs, tx_hyw: qq_hyw, tx_tang: qq_tang, tx_ht: qq_ht, tx_nki: qq_nki, tx_yx: qq_yx, tx_zddyr: qq_zddyr, tx_ly: tx_ly, tx_ikun: tx_ikun, tx_ikun2: tx_ikun2, tx_anime: tx_anime, sync_kw: sync_kw }; xcCandidates('tx', q).forEach(function (_c) { FN_MAP[_c.sid] = _c.fn; }); let list = isStrict ? (DOWNLOAD_ORDER.tx[q] || DOWNLOAD_ORDER.tx.flac || []).slice() : PLAY_ORDER.tx.slice(); list = sortByScore(action, list, q); var _own = {}; for (var _i = 0; _i < list.length; _i++) _own[list[_i]] = 1; list = list.concat(xcCandidates('tx', q, _own).map(function (c) { return c.sid; })); if (KW_FALLBACK.tx) list.push('sync_kw'); const candidates = []; for (let i = 0; i < list.length; i++) if (FN_MAP[list[i]]) candidates.push({ sid: list[i], fn: FN_MAP[list[i]] }); const timeout = isStrict ? DOWNLOAD_TOTAL_TIMEOUT : PLAY_TOTAL_TIMEOUT; return await serialTry(candidates, mi, q, 'tx', action, timeout); } async function wyGetUrl(mi, quality) { const isStrict = STRICT_LEVELS.indexOf(quality) >= 0; const q = isStrict ? quality : PLAY_LEVEL; const action = isStrict ? 'download' : 'play'; const FN_MAP = { wy_cy: wy_cy, wy_cy2: wy_cy2, wy_ikun: wy_ikun, wy_ikun_key: wy_ikun_key, wy_nx: wy_nx, wy_ht: wy_ht, wy_ht2: wy_ht2, wy_ht3: wy_ht3, wy_hyw: wy_hyw, wy_zddyr: wy_zddyr, wy_qgg: wy_qgg, wy_nanorocky: wy_nanorocky, wy_bugpk: wy_bugpk, wy_xt: wy_xt, wy_xtv2: wy_xtv2, wy_ikun2: wy_ikun2, wy_gdstudio: wy_gdstudio, wy_anime: wy_anime, sync_kw: sync_kw }; xcCandidates('wy', q).forEach(function (_c) { FN_MAP[_c.sid] = _c.fn; }); let list = isStrict ? (DOWNLOAD_ORDER.wy[q] || DOWNLOAD_ORDER.wy.flac || []).slice() : PLAY_ORDER.wy.slice(); list = sortByScore(action, list, q); var _own = {}; for (var _i = 0; _i < list.length; _i++) _own[list[_i]] = 1; list = list.concat(xcCandidates('wy', q, _own).map(function (c) { return c.sid; })); if (KW_FALLBACK.wy) list.push('sync_kw'); const candidates = []; for (let i = 0; i < list.length; i++) { if (FN_MAP[list[i]]) candidates.push({ sid: list[i], fn: FN_MAP[list[i]] }); } const timeout = isStrict ? DOWNLOAD_TOTAL_TIMEOUT : PLAY_TOTAL_TIMEOUT; return await serialTry(candidates, mi, q, 'wy', action, timeout); } async function kgGetUrl(mi, quality) { const isStrict = STRICT_LEVELS.indexOf(quality) >= 0; const q = isStrict ? quality : PLAY_LEVEL; const action = isStrict ? 'download' : 'play'; const FN_MAP = { kg_ht: kg_ht, kg_zddyr: kg_zddyr, kg_hyw: kg_hyw, kg_ikun: kg_ikun, kg_ikun2: kg_ikun2, kg_anime: kg_anime, sync_kw: sync_kw }; xcCandidates('kg', q).forEach(function (_c) { FN_MAP[_c.sid] = _c.fn; }); let list = isStrict ? (DOWNLOAD_ORDER.kg[q] || DOWNLOAD_ORDER.kg.flac || []).slice() : PLAY_ORDER.kg.slice(); list = sortByScore(action, list, q); var _own = {}; for (var _i = 0; _i < list.length; _i++) _own[list[_i]] = 1; list = list.concat(xcCandidates('kg', q, _own).map(function (c) { return c.sid; })); if (KW_FALLBACK.kg) list.push('sync_kw'); const candidates = []; for (let i = 0; i < list.length; i++) if (FN_MAP[list[i]]) candidates.push({ sid: list[i], fn: FN_MAP[list[i]] }); const timeout = isStrict ? DOWNLOAD_TOTAL_TIMEOUT : PLAY_TOTAL_TIMEOUT; return await serialTry(candidates, mi, q, 'kg', action, timeout); } async function kwGetUrl(mi, quality) { const isStrict = STRICT_LEVELS.indexOf(quality) >= 0; const q = isStrict ? quality : PLAY_LEVEL; const action = isStrict ? 'download' : 'play'; const FN_MAP = { kw_mobi: kw_mobi, kw_car: kw_car, kw_zx: kw_zx, kw_ht: kw_ht, kw_ikun: kw_ikun, kw_ikun2: kw_ikun2, kw_anime: kw_anime }; xcCandidates('kw', q).forEach(function (_c) { FN_MAP[_c.sid] = _c.fn; }); let list = isStrict ? (DOWNLOAD_ORDER.kw[q] || DOWNLOAD_ORDER.kw.flac || []).slice() : PLAY_ORDER.kw.slice(); list = sortByScore(action, list, q); var _own = {}; for (var _i = 0; _i < list.length; _i++) _own[list[_i]] = 1; list = list.concat(xcCandidates('kw', q, _own).map(function (c) { return c.sid; })); const candidates = []; for (let i = 0; i < list.length; i++) if (FN_MAP[list[i]]) candidates.push({ sid: list[i], fn: FN_MAP[list[i]] }); const timeout = isStrict ? DOWNLOAD_TOTAL_TIMEOUT : PLAY_TOTAL_TIMEOUT; return await serialTry(candidates, mi, q, 'kw', action, timeout); } async function mgGetUrl(mi, quality) { const isStrict = STRICT_LEVELS.indexOf(quality) >= 0; const q = isStrict ? quality : PLAY_LEVEL; const action = isStrict ? 'download' : 'play'; const FN_MAP = { mg_sy: mg_sy, mg_wen: mg_wen, mg_zddyr: mg_zddyr, mg_zddyr2: mg_zddyr2, sync_kw: sync_kw }; xcCandidates('mg', q).forEach(function (_c) { FN_MAP[_c.sid] = _c.fn; }); let list = isStrict ? (DOWNLOAD_ORDER.mg[q] || DOWNLOAD_ORDER.mg.flac || []).slice() : PLAY_ORDER.mg.slice(); list = sortByScore(action, list, q); var _own = {}; for (var _i = 0; _i < list.length; _i++) _own[list[_i]] = 1; list = list.concat(xcCandidates('mg', q, _own).map(function (c) { return c.sid; })); if (KW_FALLBACK.mg) list.push('sync_kw'); const candidates = []; for (let i = 0; i < list.length; i++) if (FN_MAP[list[i]]) candidates.push({ sid: list[i], fn: FN_MAP[list[i]] }); const timeout = isStrict ? DOWNLOAD_TOTAL_TIMEOUT : PLAY_TOTAL_TIMEOUT; return await serialTry(candidates, mi, q, 'mg', action, timeout); } const SOURCE_GETTERS = { tx: txGetUrl, wy: wyGetUrl, kg: kgGetUrl, kw: kwGetUrl, mg: mgGetUrl, }; async function fetchUrlBySource(source, mi, quality) { const getter = SOURCE_GETTERS[source]; if (!getter) throw new Error('未知音源: ' + source); return await getter(mi, quality); } function cleanupCache() { const now = Date.now(); if (urlCache.size > CACHE_MAX) { const keys = Array.from(urlCache.keys()); for (let i = 0; i < keys.length && urlCache.size > CACHE_MAX; i++) { const v = urlCache.get(keys[i]); if (!v || (v.expire || 0) < now) urlCache.delete(keys[i]); } } const ks = Array.from(noSourceMap.keys()); for (let i = 0; i < ks.length; i++) { const v = noSourceMap.get(ks[i]); if (v && v.expire && v.expire < now) noSourceMap.delete(ks[i]); } } const XC_CONFIG = { kw: { name: '酷我音乐', apis: [ { api: 'https://musicserver.haitangw.cc/v1/music/resolve-url', idField: ['hash', 'rid', 'songId', 'songmid', 'id'], method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }, body: { source: 'kw', rid: '{id}', level: '{quality}' }, urlField: ['data.url'], quality: { atmos: 'atmos', atmos_plus: 'atmos_plus', master: 'master' } }, { api: 'http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid={id}&br={quality}', idField: ['rid', 'hash', 'songId', 'id', 'songmid'], urlField: ['data.url'], quality: { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac', flac24bit: '4000kflac', hires: '4000kflac', atmos: '20201kmflac', atmos_plus: '20501kmflac', master: '20900kmflac' }, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36' } } ] }, kg: { name: '酷狗音乐', apis: [ { api: 'http://103.79.184.97/api/music/url?source=kg&songId={id}&quality={quality}&key=6C1F-53W0-GRKI-EVFG', idField: ['hash', 'songmid', 'id', 'rid'], headers: { 'User-Agent': 'Mozilla/5.0', 'X-Card-Key': '6C1F-53W0-GRKI-EVFG' }, urlField: ['url', 'data.url'], quality: { '128k': '128k', '320k': '320k', flac: 'flac' } }, { api: 'https://yy.zddyr.top/lx/api/?source=kg&quality={quality}&mainHash={id}', idField: ['hash', 'songmid', 'id', 'rid'], urlField: ['url'], quality: { '128k': '128k', '320k': '320k', flac: 'flac', hires: 'hires' } }, { api: 'https://musicserver.haitangw.cc/v1/music/resolve-url', idField: ['hash', 'songmid', 'id', 'rid'], method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }, body: { source: 'kg', rid: '{id}', level: '{quality}' }, urlField: ['data.url'], quality: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', hires: 'hires', atmos: 'atmos', master: 'clear' } } ] }, tx: { name: 'QQ音乐', apis: [ { api: 'http://103.79.184.97/api/music/url?source=tx&songId={id}&quality={quality}&key=6C1F-53W0-GRKI-EVFG', idField: ['songmid', 'id', 'hash'], headers: { 'User-Agent': 'Mozilla/5.0', 'X-Card-Key': '6C1F-53W0-GRKI-EVFG' }, urlField: ['url', 'data.url'], quality: { '128k': '128k', '320k': '320k', flac: 'flac', flac24bit: 'flac24bit' } }, { api: 'https://yy.zddyr.top/lx/api/?source=tx&songmid={id}&quality={quality}', idField: ['songmid', 'id', 'hash'], urlField: ['url'], quality: { '128k': '128k', '320k': '320k', flac: 'flac', hires: 'hires' } }, { api: 'https://tang.api.s01s.cn/music_open_api.php?mid={id}', idField: ['songmid', 'id', 'hash'], urlField: ['song_play_url_pq', 'song_play_url_sq', 'song_play_url_hq', 'song_play_url_standard', 'song_play_url', 'song_play_url_fq'], quality: { '128k': 'song_play_url_standard', '320k': 'song_play_url_hq', flac: 'song_play_url_sq', flac24bit: 'song_play_url_pq', atmos: 'song_play_url_pq' }, after: (data) => { if (!data) throw new Error('tang 无响应'); const fields = ['song_play_url_pq', 'song_play_url_sq', 'song_play_url_hq', 'song_play_url_standard', 'song_play_url', 'song_play_url_fq']; for (const f of fields) { if (typeof data[f] === 'string' && data[f].trim()) return data[f].trim(); } throw new Error('tang 无链接'); } }, { api: 'https://musicserver.haitangw.cc/v1/music/resolve-url', idField: ['songmid', 'id', 'hash'], method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }, body: { source: 'tx', rid: '{id}', level: '{quality}' }, urlField: ['data.url'], quality: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires', hires: 'hires', atmos: '1999', atmos_plus: '2999', master: 'jymaster' } }, { api: 'https://a.aa.cab/qq.music?msg={keyword}&n=1&type={quality}', idField: ['songmid', 'id', 'hash'], urlField: ['data.music', 'playUrl', 'url', 'data.url'], quality: { '128k': '0', '320k': '1', flac: '4', master: '5' } } ] }, wy: { name: '网易云音乐', apis: [ { api: 'https://c.wwwweb.top/music/url', idField: ['hash', 'songmid'], urlField: ['url'], method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-desktop/2.10.1' }, body: { source: 'wy', musicId: '{id}', quality: '{quality}' }, quality: { '128k': '128k', '320k': '320k', flac: 'flac', flac24bit: 'flac24bit', hires: 'hires', atmos: 'atmos', master: 'master' }, after: (data) => { if (data && data.code === 200 && data.url) return data.url; throw new Error((data && data.message) || '无数据'); } }, { api: 'https://musicserver.haitangw.cc/v1/music/resolve-url', idField: ['songmid', 'id', 'hash'], method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }, body: { source: 'wy', rid: '{id}', level: '{quality}' }, urlField: ['data.url'], quality: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires', hires: 'hires', atmos: 'jyeffect', master: 'jymaster' } }, { api: 'https://yy.zddyr.top/lx/api/?source=wy&songmid={id}&quality={quality}', idField: ['hash', 'songmid', 'id'], urlField: ['url', 'data.url'], quality: { '128k': '128k', '320k': '320k', flac: 'flac', hires: 'hires' } }, { api: 'https://mcp.nianxinxz.com/share/ceshi/wy.php?id={id}&level={quality}', idField: ['hash', 'songmid', 'id'], urlField: ['url'], quality: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires', hires: 'hires', master: 'jymaster', atmos: 'jyeffect' }, after: (data) => { if (data && data.code === 200 && data.url) return data.url; throw new Error((data && data.message) || 'mcp 无数据'); } }, { api: 'http://103.79.184.97/api/music/url?platform=wy&songId={id}&quality={quality}&key=6C1F-53W0-GRKI-EVFG', idField: ['songmid', 'songId', 'id', 'hash'], urlField: ['url', 'data.url', 'data'], quality: { '128k': '128k', '320k': '320k', flac: 'flac', flac24bit: 'flac24bit', hires: 'hires' }, headers: { 'User-Agent': 'lx-music-mobile/2.0.0', 'X-Card-Key': '6C1F-53W0-GRKI-EVFG' } } ] }, mg: { name: '咪咕音乐', apis: [ { api: 'https://yy.zddyr.top/lx/api/?source=migu&songmid={id}&quality={quality}', idField: ['songmid', 'id', 'hash'], urlField: ['url', 'data.url'], quality: { '128k': '128k', '320k': '320k', flac: 'flac', hires: 'hires' } }, { api: 'https://oiapi.net/api/MiGu_Music?msg={keyword}&br={quality}&n=1', idField: ['songmid', 'id', 'hash'], urlField: ['data.url', 'url'], quality: { '128k': 'LQ', '320k': 'HQ', flac: 'SQ', hires: 'SQ' } } ] } }; const XC_CHAIN = { master: ['master', 'atmos_plus', 'atmos'], jymaster: ['master', 'atmos_plus', 'atmos', 'jymaster'], atmos_plus: ['atmos_plus', 'atmos'], atmos: ['atmos'], sky: ['atmos_plus', 'atmos'], jyeffect: ['atmos'], hires: ['hires', 'flac24bit', 'flac'], flac24bit: ['flac24bit', 'flac'], flac: ['flac'], '320k': ['320k'], '128k': ['128k'] }; const xcSubst = (val, map) => typeof val === 'string' ? val.replace(/\\{(id|quality|keyword)\\}/g, (_, k) => map[k] ?? '') : Array.isArray(val) ? val.map(v => xcSubst(v, map)) : (val && typeof val === 'object') ? Object.fromEntries(Object.entries(val).map(([k, v]) => [k, xcSubst(v, map)])) : val; const xcHas = (api, name) => [api.api, api.body, api.headers].some(v => v && JSON.stringify(v).includes('{' + name + '}')); function xcMakeFn(platform, api, levelMap) { return async function xcApi(mi, q) { const level = levelMap[q]; if (!level) throw new Error('不支持 ' + q); const needId = xcHas(api, 'id'); const needKw = xcHas(api, 'keyword'); const id = needId ? idOf(mi, platform) : ''; if (needId && !id) throw new Error('缺少ID'); const kw = needKw ? encodeURIComponent(mi.name || mi.title || mi.songname || '') : ''; if (needKw && !kw) throw new Error('缺少歌曲名'); const map = { id: id, keyword: kw, quality: api.quality[level] }; const url = xcSubst(api.api, map); const headers = api.headers ? xcSubst(api.headers, map) : { 'User-Agent': 'Mozilla/5.0' }; let data; if ((api.method || 'GET') === 'POST') { data = await httpPost(url, api.body ? xcSubst(api.body, map) : {}, headers); } else { data = await httpGet(url, null, headers); } let out = null; if (typeof api.after === 'function') { const parsed = api.after(data); out = typeof parsed === 'string' ? parsed : pickField(parsed, api.urlField || ['url']); } else { out = pickField(data, api.urlField || ['url', 'data.url']); } if (!out) throw new Error('无URL'); return httpsToHttp(out); }; } const XC_SOURCES = (function compile() { const out = {}; Object.keys(XC_CONFIG).forEach(function (p) { const byLevel = {}; XC_CONFIG[p].apis.forEach(function (api, i) { const sid = 'std_' + p + '_' + (api.method === 'POST' ? 'p' : 'g') + i; const declared = Object.keys(api.quality || {}); const levelMap = {}; Object.keys(XC_CHAIN).forEach(function (want) { for (let i = 0; i < XC_CHAIN[want].length; i++) { const lv = XC_CHAIN[want][i]; if (declared.indexOf(lv) >= 0) { levelMap[want] = lv; break; } } }); if (!Object.keys(levelMap).length) return; const fn = xcMakeFn(p, api, levelMap); Object.keys(levelMap).forEach(function (lv) { (byLevel[lv] = byLevel[lv] || []).push({ sid: sid, fn: fn }); }); }); out[p] = byLevel; }); return out; })(); function xcCandidates(platform, q, existingSids) { const arr = (XC_SOURCES[platform] || {})[q] || []; const seen = {}, list = []; for (let i = 0; i < arr.length; i++) { if (seen[arr[i].sid]) continue; if (existingSids && existingSids[arr[i].sid]) continue; seen[arr[i].sid] = 1; list.push(arr[i]); } return list; } function syncQualityTable() { const ORDER = ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master', 'jymaster', 'sky', 'jyeffect']; Object.keys(XC_SOURCES).forEach(function (p) { if (!sourceConfig[p]) return; const set = {}; sourceConfig[p].qualitys.forEach(function (q) { set[q] = 1; }); Object.keys(XC_SOURCES[p]).forEach(function (lv) { if ((XC_SOURCES[p][lv] || []).length) set[lv] = 1; }); sourceConfig[p].qualitys = ORDER.filter(function (q) { return set[q]; }); }); } const sourceConfig = { tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master', 'jyeffect', 'sky', 'jymaster'] }, wy: { name: '网易云', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master', 'jymaster', 'sky', 'jyeffect'] }, kg: { name: '酷狗', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'master', 'jymaster', 'sky'] }, kw: { name: '酷我', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'] }, mg: { name: '咪咕', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'] }, }; syncQualityTable(); const handleGetMusicUrl = async (source, musicInfo, quality) => { const songId = musicInfo.hash ?? musicInfo.songmid ?? musicInfo.id; if (!songId) throw new Error('无法获取歌曲ID'); const title = musicInfo.title || musicInfo.name || '未知歌曲'; const singer = musicInfo.artist || musicInfo.singer || '未知歌手'; const t0 = Date.now(); const supported = sourceConfig[source] ? sourceConfig[source].qualitys : ['128k']; const targetQuality = supported.indexOf(quality) >= 0 ? quality : (supported[supported.length - 1] || '128k'); const hostSize = expectedSize(musicInfo, targetQuality); const expLog = hostSize > 0 ? (hostSize / 1048576).toFixed(2) + 'mb' : '未知'; log('--- 开始 | ' + source + ' | ' + targetQuality + ' | ' + title + ' - ' + singer + ' | id=' + songId + ' | ' + expLog); try { const pack = await getOrFetchUrl(source, musicInfo, targetQuality); const url = pack._url; const fromCache = pack._fromCache; const cost = Date.now() - t0; const sid = sidMap.get(String(url)) || (fromCache ? '缓存' : '未知'); log('--- 结束 | ' + (fromCache ? '命中缓存' : '成功') + ' | ' + cost + 'ms | 最终使用源: ' + sid + (fromCache ? ' | ' + String(url) : '')); return url; } catch (e) { log('--- 结束 | 失败 | ' + (Date.now() - t0) + 'ms | ' + (e && e.message ? e.message : String(e)).slice(0, 160)); throw e; } }; on(EVENT_NAMES.request, function (payload) { const action = payload.action, source = payload.source, info = payload.info; if (action !== 'musicUrl') return Promise.reject(new Error('action not support')); if (!info || !info.musicInfo) return Promise.reject(new Error('请求参数不完整'));\ncleanupCache();\nconst q = info.type || PLAY_LEVEL;\nreturn handleGetMusicUrl(source, info.musicInfo, q);\n});\nsend(EVENT_NAMES.inited, {\nopenDevTools: false,\nsources: sourceConfig,\n});\n" },
    { id: "feichangdao", label: "非常刀", src: "/*!\n * @name 非常刀\n * @description 聚合音源，进群链接 https://t.me/gydjlfk\n * @version v5\n * @author 群主要进去\n */\n\nconst { EVENT_NAMES, request, on, send } = globalThis.lx\n\n// ========== API 端点 ==========\nconst CHKSZ_API = 'https://api.chksz.top/api'\nconst XINGHAI_API = 'https://music-api.gdstudio.xyz/api.php?use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light'\nconst SUYIN_QQ_API = 'https://oiapi.net/api/QQ_Music'\nconst SUYIN_QQ_KEY = 'oiapi-ef6133b7-ac2f-dc7d-878c-d3e207a82575'\nconst SUYIN_163_API = 'https://oiapi.net/api/Music_163'\nconst SUYIN_KW_API = 'https://oiapi.net/api/Kuwo'\nconst SUYIN_MG_API = 'https://api.xcvts.cn/api/music/migu'\nconst QISHUI_SEARCH_API = 'https://api-vehicle.volcengine.com/v2/search/type'\nconst QISHUI_H5_API = 'https://api.qishui.com/luna/h5/track'\n\n// ========== 音质映射 ==========\nconst CHKSZ_LEVEL = { '128k': 'standard', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'jymaster' }\nconst CHKSZ_FALLBACK = {\n  jymaster: ['jymaster', 'lossless', 'exhigh', 'standard'],\n  lossless: ['lossless', 'exhigh', 'standard'],\n  exhigh: ['exhigh', 'standard'],\n  standard: ['standard'],\n}\nconst XINGHAI_BR = { '128k': '128', '192k': '192', '320k': '320', 'flac': '740', 'flac24bit': '999' }\nconst XINGHAI_SRC = { wy: 'netease', tx: 'tencent', kw: 'kuwo', kg: 'kugou', mg: 'migu' }\nconst SUYIN_QQ_BR = { '128k': 7, '320k': 5, 'flac': 4, 'hires': 3, 'flac24bit': 1, 'master': 1 }\nconst SUYIN_KW_BR = { 'flac': 1, '320k': 5, '128k': 7 }\n\n// ========== 长青/念心 URL 模板 ==========\nconst CHANGQING = {\n  tx: 'http://175.27.166.236/kgqq/qq.php?type=mp3&id={id}&level={level}',\n  wy: 'http://175.27.166.236/wy/wy.php?type=mp3&id={id}&level={level}',\n  kw: 'https://musicapi.haitangw.net/music/kw.php?type=mp3&id={id}&level={level}',\n  kg: 'https://music.haitangw.cc/kgqq/kg.php?type=mp3&id={id}&level={level}',\n  mg: 'https://music.haitangw.cc/musicapi/mg.php?type=mp3&id={id}&level={level}',\n}\nconst NIANXIN = {\n  tx: 'https://music.nxinxz.com/kgqq/tx.php?id={id}&level={level}&type=mp3',\n  wy: 'http://music.nxinxz.com/wy.php?id={id}&level={level}&type=mp3',\n  kw: 'http://music.nxinxz.com/kw.php?id={id}&level={level}&type=mp3',\n  kg: 'https://music.nxinxz.com/kgqq/kg.php?id={id}&level={level}&type=mp3',\n  mg: 'http://music.nxinxz.com/mg.php?id={id}&level={level}&type=mp3',\n}\n\n// ========== 缓存 ==========\nconst cache = new Map()\nconst CACHE_TTL = 300000\nconst CACHE_MAX = 200\n\nfunction cacheGet(key) {\n  const c = cache.get(key)\n  if (!c) return null\n  if (Date.now() - c.ts > CACHE_TTL) { cache.delete(key); return null }\n  return c.val\n}\n\nfunction cacheSet(key, val) {\n  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value)\n  cache.set(key, { val, ts: Date.now() })\n}\n\n// ========== 工具函数 ==========\nfunction httpGet(url, { timeout = 10000, headers = {} } = {}) {\n  return new Promise((resolve, reject) => {\n    request(url, { method: 'GET', timeout, headers: { Accept: 'application/json', ...headers } }, (err, resp) => {\n      if (err) return reject(new Error(err.message))\n      try {\n        resolve(typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body)\n      } catch { reject(new Error('响应解析失败')) }\n    })\n  })\n}\n\nfunction validateUrl(url) {\n  if (typeof url === 'string' && /^https?:\\/\\//.test(url)) return url\n  throw new Error('无效URL')\n}\n\nfunction getSongId(info) {\n  return (info.hash || info.songmid || info.id || info.rid || info.songId || '').toString()\n}\n\nfunction getQqSongId(info) {\n  const mid = info.meta?.qq?.mid || info.meta?.mid || info.songmid || (typeof info.id === 'string' && !/^\\d+$/.test(info.id) ? info.id : null)\n  if (mid) return { type: 'mid', value: mid }\n  const songid = info.meta?.qq?.songid || info.meta?.songid || info.id\n  if (songid) return { type: 'songid', value: songid }\n  return null\n}\n\nfunction qualityToLevel(q) {\n  if (['flac', 'flac24bit', '24bit', 'hires', 'master'].includes(q)) return 'lossless'\n  if (['320k', '192k'].includes(q)) return 'exhigh'\n  return 'standard'\n}\n\nfunction cleanText(text) {\n  if (!text) return ''\n  return text.replace(/（[^）]*）/g, '').replace(/\\([^)]*\\)/g, '').replace(/\\[[^\\]]*\\]/g, '')\n    .replace(/\\s+/g, '').replace(/[【】《》\"\"\"'''·,，。!！?？:：;；/\\\\|\\-]/g, '').trim().toLowerCase()\n}\n\nfunction formatDuration(ms) {\n  const sec = typeof ms === 'number' ? Math.floor(ms > 1000 ? ms / 1000 : ms) : 0\n  if (sec <= 0) return '00:00'\n  return `${Math.floor(sec / 60).toString().padStart(2, '0')}:${(sec % 60).toString().padStart(2, '0')}`\n}\n\nfunction buildSearchKeywords(info) {\n  const kws = []\n  if (info.singer) kws.push({ kw: `${info.name} ${info.singer}`, strict: true })\n  if (info.albumName || info.album) kws.push({ kw: `${info.name} ${info.albumName || info.album}`, strict: true })\n  kws.push({ kw: info.name, strict: false })\n  return kws\n}\n\nfunction checkSongMatch(apiName, apiArtist, musicInfo) {\n  const a = cleanText(apiName), b = cleanText(musicInfo.name || '')\n  if (!a || !b || (!a.includes(b) && !b.includes(a))) return false\n  const singer = cleanText(musicInfo.singer || '')\n  if (singer) {\n    const c = cleanText(apiArtist || '')\n    if (c && !c.includes(singer) && !singer.includes(c)) return false\n  }\n  return true\n}\n\n// ========== Provider: CHKSZ (网易云) ==========\nasync function chkszGetUrl(info, quality) {\n  const level = CHKSZ_LEVEL[quality] || 'standard'\n  const levels = CHKSZ_FALLBACK[level] || ['standard']\n  const id = getSongId(info)\n  if (!id) throw new Error('缺少ID')\n  for (const lv of levels) {\n    try {\n      const body = await httpGet(`${CHKSZ_API}/163_music?id=${id}&level=${lv}`, { headers: { Referer: 'https://cp.chksz.top/' } })\n      if (body?.code === 200 && body.data?.url) return body.data.url\n    } catch { continue }\n  }\n  throw new Error('CHKSZ失败')\n}\n\n// ========== Provider: 星海 (全平台) ==========\nasync function xinghaiGetUrl(platform, info, quality) {\n  const source = XINGHAI_SRC[platform]\n  const br = XINGHAI_BR[quality] || '320'\n  const id = getSongId(info)\n  if (!source || !id) throw new Error('参数缺失')\n  const body = await httpGet(`${XINGHAI_API}&types=url&source=${source}&id=${encodeURIComponent(id)}&br=${br}`)\n  return validateUrl(body?.url)\n}\n\n// ========== Provider: 溯音QQ ==========\nasync function suyinQQGetUrl(info, quality) {\n  const qqId = getQqSongId(info)\n  if (!qqId) throw new Error('缺少QQ歌曲ID')\n  const startBr = SUYIN_QQ_BR[quality] || 5\n  const brs = [...new Set([startBr, 4, 5, 7])]\n  for (const br of brs) {\n    try {\n      const params = `key=${SUYIN_QQ_KEY}&type=json&br=${br}&n=1&${qqId.type}=${qqId.value}`\n      const body = await httpGet(`${SUYIN_QQ_API}?${params}`)\n      const url = body?.data?.music || body?.data?.url || extractUrlFromMsg(body?.data?.message || body?.message)\n      if (url) return validateUrl(url)\n    } catch { continue }\n  }\n  throw new Error('溯音QQ失败')\n}\n\nfunction extractUrlFromMsg(msg) {\n  if (!msg) return null\n  const m = msg.match(/https?:\\/\\/[^\\s\"'<>]+/)\n  return m ? m[0] : null\n}\n\n// ========== Provider: 溯音163 ==========\nasync function suyin163GetUrl(info) {\n  const id = getSongId(info)\n  if (!id) throw new Error('缺少ID')\n  const body = await httpGet(`${SUYIN_163_API}?id=${id}`)\n  const data = Array.isArray(body?.data) ? body.data[0] : body?.data\n  return validateUrl(data?.url)\n}\n\n// ========== Provider: 溯音酷我 (搜索式) ==========\nasync function suyinKwGetUrl(info, quality) {\n  const br = SUYIN_KW_BR[quality] || 5\n  for (const { kw, strict } of buildSearchKeywords(info)) {\n    try {\n      const body = await httpGet(`${SUYIN_KW_API}?msg=${encodeURIComponent(kw)}&n=1&br=${br}`)\n      const url = body?.data?.url || extractUrlFromMsg(body?.data?.message || body?.message)\n      if (url && (!strict || checkSongMatch(body?.data?.song || '', body?.data?.singer || '', info)))\n        return validateUrl(url)\n    } catch { continue }\n  }\n  throw new Error('溯音酷我失败')\n}\n\n// ========== Provider: 溯音咪咕 (搜索式) ==========\nasync function suyinMgGetUrl(info) {\n  for (const { kw, strict } of buildSearchKeywords(info)) {\n    try {\n      const body = await httpGet(`${SUYIN_MG_API}?gm=${encodeURIComponent(kw)}&n=1&num=1&type=json`)\n      if (body?.code === 200 && body?.music_url) {\n        if (!strict || checkSongMatch(body.title || '', body.artist || '', info))\n          return validateUrl(body.music_url)\n      }\n    } catch { continue }\n  }\n  throw new Error('溯音咪咕失败')\n}\n\n// ========== Provider: 模板URL (长青/念心) ==========\nasync function templateGetUrl(platform, info, quality, templates) {\n  const tpl = templates[platform]\n  if (!tpl) throw new Error('模板不支持该平台')\n  const id = getSongId(info)\n  if (!id) throw new Error('缺少ID')\n  const level = qualityToLevel(quality)\n  const url = tpl.replace('{id}', encodeURIComponent(id)).replace('{level}', level)\n  const body = await httpGet(url)\n  return validateUrl(body?.url || body?.data?.url || extractUrlFromMsg(typeof body === 'string' ? body : JSON.stringify(body)))\n}\n\n// ========== Provider: 汽水H5 (免费直链) ==========\nasync function qishuiH5GetUrl(info) {\n  const id = getSongId(info)\n  if (!id) throw new Error('缺少ID')\n  const body = await httpGet(`${QISHUI_H5_API}?track_id=${id}`)\n  const songStr = body?.track_player?.video_model\n  if (!songStr) throw new Error('汽水H5无数据')\n  const song = JSON.parse(songStr).video_list?.[0]\n  if (!song?.main_url) throw new Error('汽水H5无链接')\n  return validateUrl(song.main_url)\n}\n\n// ========== 回退链 ==========\nconst CHAINS = {\n  wy: [\n    { name: 'CHKSZ', fn: (si, q) => chkszGetUrl(si, q) },\n    { name: '星海', fn: (si, q) => xinghaiGetUrl('wy', si, q) },\n    { name: '溯音163', fn: (si, q) => suyin163GetUrl(si) },\n    { name: '长青', fn: (si, q) => templateGetUrl('wy', si, q, CHANGQING) },\n    { name: '念心', fn: (si, q) => templateGetUrl('wy', si, q, NIANXIN) },\n  ],\n  tx: [\n    { name: '溯音QQ', fn: (si, q) => suyinQQGetUrl(si, q) },\n    { name: '星海', fn: (si, q) => xinghaiGetUrl('tx', si, q) },\n    { name: '长青', fn: (si, q) => templateGetUrl('tx', si, q, CHANGQING) },\n    { name: '念心', fn: (si, q) => templateGetUrl('tx', si, q, NIANXIN) },\n  ],\n  kw: [\n    { name: '星海', fn: (si, q) => xinghaiGetUrl('kw', si, q) },\n    { name: '溯音酷我', fn: (si, q) => suyinKwGetUrl(si, q) },\n    { name: '长青', fn: (si, q) => templateGetUrl('kw', si, q, CHANGQING) },\n    { name: '念心', fn: (si, q) => templateGetUrl('kw', si, q, NIANXIN) },\n  ],\n  kg: [\n    { name: '星海', fn: (si, q) => xinghaiGetUrl('kg', si, q) },\n    { name: '长青', fn: (si, q) => templateGetUrl('kg', si, q, CHANGQING) },\n    { name: '念心', fn: (si, q) => templateGetUrl('kg', si, q, NIANXIN) },\n  ],\n  mg: [\n    { name: '星海', fn: (si, q) => xinghaiGetUrl('mg', si, q) },\n    { name: '溯音咪咕', fn: (si, q) => suyinMgGetUrl(si) },\n    { name: '长青', fn: (si, q) => templateGetUrl('mg', si, q, CHANGQING) },\n    { name: '念心', fn: (si, q) => templateGetUrl('mg', si, q, NIANXIN) },\n  ],\n  qs: [\n    { name: '汽水H5', fn: (si, q) => qishuiH5GetUrl(si) },\n  ],\n}\n\nasync function getUrlWithFallback(platform, songInfo, quality) {\n  const chain = CHAINS[platform]\n  if (!chain) throw new Error('不支持的平台')\n\n  const key = `url_${platform}_${getSongId(songInfo)}_${quality}`\n  const cached = cacheGet(key)\n  if (cached) return cached\n\n  // Phase 1: 前3个源并发竞速\n  const concurrent = chain.slice(0, 3)\n  try {\n    const url = await Promise.any(concurrent.map(s => s.fn(songInfo, quality).then(validateUrl)))\n    cacheSet(key, url)\n    return url\n  } catch {}\n\n  // Phase 2: 剩余源顺序尝试\n  for (const s of chain.slice(3)) {\n    try {\n      const url = validateUrl(await s.fn(songInfo, quality))\n      cacheSet(key, url)\n      return url\n    } catch { continue }\n  }\n\n  throw new Error('所有音源均失败')\n}\n\n// ========== 事件处理 ==========\non(EVENT_NAMES.request, async ({ action, source, info }) => {\n  try {\n    switch (action) {\n      case 'musicUrl': return await handleMusicUrl(source, info)\n      case 'search': return await handleSearch(source, info)\n      case 'lyric': return await handleLyric(source, info)\n      default: throw new Error('不支持的操作')\n    }\n  } catch (error) {\n    console.error(`[非常刀] ${source} ${action} 错误:`, error.message)\n    throw error\n  }\n})\n\nasync function handleMusicUrl(source, info) {\n  if (!info?.musicInfo) throw new Error('需要歌曲信息')\n  return await getUrlWithFallback(source, info.musicInfo, info.type || '128k')\n}\n\n// ========== 搜索 ==========\nasync function handleSearch(source, info) {\n  if (!info?.keyword) throw new Error('需要搜索关键词')\n  const keyword = info.keyword.trim()\n  const limit = Math.min(info.limit || 20, 30)\n\n  switch (source) {\n    case 'wy': return await searchChksz(keyword, limit)\n    case 'kw': return await searchKuwo(keyword, limit)\n    case 'mg': return await searchMigu(keyword, limit)\n    case 'qs': return await searchQishui(keyword, limit)\n    default: throw new Error('该平台不支持搜索')\n  }\n}\n\nasync function searchChksz(keyword, limit) {\n  const body = await httpGet(`${CHKSZ_API}/163_search?keyword=${encodeURIComponent(keyword)}&limit=${limit}`, { headers: { Referer: 'https://cp.chksz.top/' } })\n  if (body?.code !== 200) throw new Error('搜索失败')\n  const items = Array.isArray(body.data) ? body.data : (body.data?.songs || [])\n  if (!items.length) throw new Error('未找到相关歌曲')\n  return items.slice(0, limit).map(s => ({\n    name: s.name || '', singer: s.artists || '',\n    albumName: typeof s.album === 'string' ? s.album : (s.album?.name || ''),\n    id: s.id, source: 'wy', interval: formatDuration(s.duration),\n    meta: { picture: s.picUrl || '', wy: { id: s.id, url_id: s.id, lyric_id: s.id } }\n  }))\n}\n\nasync function searchKuwo(keyword, limit) {\n  const results = []\n  for (let page = 1; results.length < limit && page <= 3; page++) {\n    try {\n      const body = await httpGet(`${SUYIN_KW_API}?msg=${encodeURIComponent(keyword)}&n=${page}`)\n      const d = body?.data\n      if (!d?.song) break\n      results.push({\n        name: d.song || '', singer: d.singer || '', albumName: d.album || '',\n        id: d.rid || `kw_${Date.now()}_${page}`, source: 'kw',\n        interval: formatDuration(d.duration || d.time),\n        meta: { kw: { id: d.rid || d.id } }\n      })\n    } catch { break }\n  }\n  if (!results.length) throw new Error('未找到相关歌曲')\n  return results\n}\n\nasync function searchMigu(keyword, limit) {\n  const results = []\n  for (let page = 1; results.length < limit && page <= 3; page++) {\n    try {\n      const body = await httpGet(`${SUYIN_MG_API}?gm=${encodeURIComponent(keyword)}&n=${page}&num=1&type=json`)\n      if (body?.code !== 200 || !body.title) break\n      results.push({\n        name: body.title || '', singer: body.artist || '', albumName: body.album || '',\n        id: `mg_${Date.now()}_${page}`, source: 'mg', interval: body.duration || '00:00',\n        meta: { mg: { id: body.id || '' } }\n      })\n    } catch { break }\n  }\n  if (!results.length) throw new Error('未找到相关歌曲')\n  return results\n}\n\n// ========== 歌词 ==========\nasync function handleLyric(source, info) {\n  if (source !== 'qs') throw new Error('该平台不支持歌词')\n  const id = getSongId(info?.musicInfo || {})\n  if (!id) throw new Error('缺少ID')\n  const body = await httpGet(`${QISHUI_H5_API}?track_id=${id}`)\n  const raw = body?.lyric?.content || ''\n  if (!raw) throw new Error('无歌词')\n  return { lyric: krcToLrc(raw) }\n}\n\nfunction krcToLrc(krc) {\n  const lines = krc.split('\\n')\n  const result = []\n  for (const line of lines) {\n    const m = line.match(/^\\[(\\d+),(\\d+)\\](.*)$/)\n    if (!m) continue\n    const startMs = parseInt(m[1])\n    const min = Math.floor(startMs / 60000)\n    const sec = Math.floor((startMs % 60000) / 1000)\n    const ms = Math.floor((startMs % 1000) / 10)\n    const text = m[3].replace(/<\\d+,\\d+,\\d+>/g, '')\n    if (text.trim()) result.push(`[${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}.${String(ms).padStart(2,'0')}]${text}`)\n  }\n  return result.join('\\n')\n}\n\nasync function searchQishui(keyword, limit) {\n  const body = await httpGet(`${QISHUI_SEARCH_API}?keyword=${encodeURIComponent(keyword)}&search_type=music&limit=${limit}&real_offset=0&search_source=qishui`)\n  const items = body?.data?.list\n  if (!Array.isArray(items) || !items.length) throw new Error('未找到相关歌曲')\n  return items.slice(0, limit).map(s => ({\n    name: s.title || '', singer: s.author_info?.name || '', albumName: '',\n    id: s.item_id, source: 'qs', interval: formatDuration(s.duration),\n    img: s.cover_url || '',\n    meta: { picture: s.cover_url || '', qs: { id: s.item_id } }\n  }))\n}\n\n// ========== 初始化 ==========\nsend(EVENT_NAMES.inited, {\n  openDevTools: false,\n  sources: {\n    wy: { name: '网易云音乐', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k', '320k', 'flac', 'flac24bit'], defaultQuality: 'flac' },\n    tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] },\n    kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k', '320k', 'flac'] },\n    kg: { name: '酷狗音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] },\n    mg: { name: '咪咕音乐', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k', '320k', 'flac'] },\n    qs: { name: '汽水音乐', type: 'music', actions: ['musicUrl', 'search', 'lyric'], qualitys: ['128k'] },\n  }\n})\n\nconsole.log('[非常刀] v4 已加载 - 网易/QQ/酷我/酷狗/咪咕/汽水 多源聚合')" },
    { id: "kulao", label: "裤佬", src: "/*!\n * @name         👖裤佬SVIP音源(二改整合版)\n * @description  基于安妮独家音源v4 + 星海音乐源v3.2.12 重构，v3.1.0 起按墨澜聚合音源 + 星海音乐源架构重写代码组织\n * @description  官网 https://Jsnzkpg.github.io\n * @version      v3.1.0\n * @author       裤佬 | 安妮 | 星海 | 墨澜\n * @homepage     https://Jsnzkpg.github.io\n * @license      仅供学习交流，请支持正版\n * @update       2026-12-01\n * @changelog\n *    1. 按墨澜 + 星海架构重写：用户配置区 / URL_CONFIG / 集中消息表 / 工具层 / 缓存层 / 网络层 / 核心层 / 事件层 / 启动层\n *    2. 引入 buildUrl、requestWithFallback、safeParseBody、processKwEncryptedUrl、extraCache 等公共能力\n *    3. 事件分发改为 switch(action)，启动改为 IIFE 并输出诊断日志\n *    4. 完整保留五平台覆盖、全部取流回退链、QSVIP 搜索与 SVIP 高音质能力\n */\n\nconst { EVENT_NAMES, request, on, send, env, version } = globalThis.lx;\n\n// ==================== 用户配置区域 ====================\n// 若需使用 ChKSz 接口（网易 SVIP / QQ 高音质），填入 apikey；留空则自动跳过该通道\nconst CHKSZ_CONFIG = {\n    apikey: '',\n    enableNetease: true,\n    enableQQ: true,\n};\n\n// 酷我加密无损链接代理解密配置\nconst KW_DECRYPT_PROXY = {\n    url: '',\n    allowEncryptedLossless: false,\n    urlParamName: 'url',\n    ekeyParamName: 'ekey',\n};\n\n// ==================== URL 配置（星海式域名 / 路径分离） ====================\nconst URL_CONFIG = {\n    domains: {\n        kgAnnie: 'https://api.music.lerd.dpdns.org',\n        txVkeys: 'https://api.vkeys.cn',\n        kwMobi: 'http://nmobi.kuwo.cn',\n        wyWeb: 'https://c.wwwweb.top',\n        xhPrimary: 'https://yy.zddyr.top',\n        xhFallback: 'https://zrcdy.dpdns.org',\n        gdStudio: 'https://music-api.gdstudio.xyz',\n        chksz: 'https://api.chksz.com',\n        qsVip: 'https://api.qs.vip',\n        qsVipFallback: 'https://api.qs.la',\n    },\n    paths: {\n        kgAnnie: '/kg',\n        txVkeys: '/v2/music/tencent/geturl',\n        kwMobi: '/mobi.s',\n        wyWeb: '/music/url',\n        backend: '/lx/api/',\n        gdApi: '/api.php',\n        chkszWy: '/api/163_music',\n        chkszTx: '/api/qq_music',\n        qsVip: '/music/',\n    },\n    gdParams: 'use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light',\n};\n\nconst buildUrl = (domainKey, pathKey, extraQuery = '') => {\n    const domain = URL_CONFIG.domains[domainKey];\n    const path = URL_CONFIG.paths[pathKey] || '';\n    if (!domain) throw new Error(`URL配置错误: ${domainKey}`);\n    let url = domain + path;\n    if (extraQuery) url += (url.includes('?') ? '&' : '?') + extraQuery.replace(/^[?&]/, '');\n    return url;\n};\n\n// 主域名被 DNS 污染 / 5xx 时按序回退（仅用于搜索接口，取流链仍显式列出各后端）\nconst fallbackChain = (urls) => [...new Set(urls.filter(Boolean))];\n\nconst requestWithFallback = (urls, options, callback) => {\n    const chain = fallbackChain(urls);\n    if (chain.length <= 1) return request(chain[0] || '', options, callback);\n    const tryAt = (i) => {\n        request(chain[i], options, (err, resp) => {\n            const failed = !!err || !resp ||\n                (typeof resp.statusCode === 'number' && resp.statusCode >= 500);\n            if (!failed || i + 1 >= chain.length) return callback(err, resp);\n            tryAt(i + 1);\n        });\n    };\n    tryAt(0);\n};\n\n// ==================== 常量定义 ====================\nconst SCRIPT_VERSION = 'v3.1.0';\nconst SCRIPT_NAME = 'KuLaoSVIPSource';\n\nconst PLATFORMS = ['wy', 'tx', 'kw', 'kg', 'mg'];\nconst PLATFORM_NAMES = {\n    wy: '网易云音乐', tx: 'QQ音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐',\n};\nconst SOURCE_MAP = { wy: 'netease', tx: 'qq', kw: 'kw', kg: 'kg', mg: 'migu' };\n\nconst MUSIC_QUALITIES = {\n    wy: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'jyeffect', 'sky', 'jymaster'],\n    tx: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'master'],\n    kw: ['128k', '320k', 'flac', 'flac24bit', 'hires'],\n    kg: ['128k', '320k', 'flac', 'flac24bit', 'hires'],\n    mg: ['128k', '320k', 'flac', 'flac24bit'],\n};\n\nconst QUALITY_ORDER = ['jymaster', 'sky', 'jyeffect', 'master', 'hires', 'flac24bit', 'atmos', 'flac', '320k', '192k', '128k'];\n\nconst QUALITY_MAP = {\n    kg: { '128k': '128k', '320k': '320k', 'flac': 'flac', 'flac24bit': 'flac24bit', 'hires': 'flac24bit' },\n    tx: { '128k': '6', '192k': '7', '320k': '8', 'flac': '10', 'flac24bit': '11', 'hires': '11', 'atmos': '13', 'master': '14' },\n    kw: { '128k': '128kmp3', '320k': '320kmp3', 'flac': '2000kflac', 'flac24bit': '4000kflac', 'hires': '4000kflac' },\n    wy: { '128k': '128k', '192k': '128k', '320k': '320k', 'flac': 'flac', 'flac24bit': 'flac24bit', 'hires': 'hires', 'jyeffect': 'hires', 'sky': 'atmos', 'jymaster': 'master' },\n    mg: { '128k': '128k', '320k': '320k', 'flac': 'flac', 'flac24bit': 'flac24bit' },\n};\nconst GD_BR_MAP = { '128k': '128', '192k': '192', '320k': '320', 'flac': '740', 'flac24bit': '999', 'hires': '999' };\nconst CHKSZ_WY_LEVEL = { '128k': 'standard', '192k': 'exhigh', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'hires', 'hires': 'hires', 'jyeffect': 'jyeffect', 'sky': 'sky', 'jymaster': 'jymaster' };\nconst CHKSZ_TX_SIZE = { '128k': '128k', '192k': '320k', '320k': '320k', 'flac': 'flac', 'flac24bit': 'hires', 'hires': 'hires', 'atmos': 'master', 'master': 'master' };\n\n// ==================== 集中消息表（墨澜式字符串集中管理） ====================\nconst MSG = {\n    unsupportedSource: (s) => `不支持的音乐源: ${s}`,\n    unsupportedPlatform: (p) => `不支持的平台: ${p}`,\n    unsupportedAction: (a) => `不支持的操作: ${a}`,\n    incompleteParams: '参数不完整',\n    missingKgHash: '缺少酷狗歌曲hash',\n    missingTxMid: '缺少QQ songmid',\n    missingKwId: '缺少酷我歌曲ID',\n    missingWyId: '缺少网易歌曲ID',\n    missingSongId: '缺少歌曲标识符',\n    missingQqMid: '缺少QQ mid',\n    noKwQuality: '不支持的酷我音质',\n    chkszNoKey: 'ChKSz未配置apikey',\n    chkszWyNoQuality: (q) => `ChKSz不支持网易音质:${q}`,\n    chkszTxNoQuality: (q) => `ChKSz不支持QQ音质:${q}`,\n    allFailed: (e) => `所有接口均失败: ${e}`,\n    searchFailed: 'QSVIP搜索全部失败',\n    searchError: 'QSVIP搜索异常',\n    invalidUrl: '返回无效URL',\n    inited: '音源初始化完成',\n};\n\n// ==================== 工具函数层 ====================\nfunction isBuffer(obj) {\n    return obj && typeof obj === 'object' &&\n        ((typeof Buffer !== 'undefined' && Buffer.isBuffer(obj)) ||\n        (typeof obj.constructor === 'function' && obj.constructor.name === 'Buffer'));\n}\n\nfunction safeParseBody(body) {\n    if (typeof body === 'string') {\n        const t = body.trim();\n        if (/^[{[\"]/.test(t)) { try { return JSON.parse(t); } catch (e) {} }\n        return body;\n    }\n    if (typeof body === 'object' && body !== null) {\n        try { if (typeof body.toString === 'function' && body.toString() !== '[object Object]') body = body.toString('utf-8'); } catch (e) {}\n        if (typeof body === 'object' && !isBuffer(body)) return body;\n    }\n    try {\n        if (isBuffer(body)) {\n            if (globalThis.lx?.utils?.buffer?.bufToString) body = globalThis.lx.utils.buffer.bufToString(body, 'utf-8');\n            else if (typeof Buffer !== 'undefined') body = Buffer.from(body).toString('utf-8');\n            else body = String(body);\n        }\n    } catch (e) {}\n    if (typeof body === 'string') {\n        const t = body.trim();\n        if (/^[{[\"]/.test(t)) { try { return JSON.parse(t); } catch (e) {} }\n    }\n    return body;\n}\n\nconst httpFetch = (url, options = {}) => new Promise((resolve, reject) => {\n    request(url, { timeout: 5000, ...options }, (err, resp) => {\n        if (err) return reject(err);\n        resolve({ statusCode: resp.statusCode, headers: resp.headers || {}, body: safeParseBody(resp.body) });\n    });\n});\n\nfunction buildQuery(params) {\n    return Object.keys(params)\n        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)\n        .join('&');\n}\n\nfunction mapQuality(quality, avail) {\n    if (avail.includes(quality)) return quality;\n    for (const q of QUALITY_ORDER) if (avail.includes(q)) return q;\n    return avail[0] || '128k';\n}\n\nfunction getSongId(info) {\n    return info?.hash || info?.songmid || info?.id || info?.rid || '';\n}\n\nfunction simpleGetQueryParam(url, key) {\n    if (typeof url !== 'string' || !url) return null;\n    const qIdx = url.indexOf('?');\n    if (qIdx < 0) return null;\n    let query = url.substring(qIdx + 1);\n    const hashIdx = query.indexOf('#');\n    if (hashIdx >= 0) query = query.substring(0, hashIdx);\n    for (const p of query.split('&')) {\n        const eq = p.indexOf('=');\n        if (eq < 0) continue;\n        if (p.substring(0, eq) === key) {\n            try { return decodeURIComponent(p.substring(eq + 1)); } catch (e) { return p.substring(eq + 1); }\n        }\n    }\n    return null;\n}\n\n// 酷我加密无损链接处理（星海式独立工具）\nfunction processKwEncryptedUrl(data, source) {\n    if (source !== 'kw' || !KW_DECRYPT_PROXY.allowEncryptedLossless) return data?.url || '';\n    let ekey = null;\n    if (data?.ekey) ekey = (typeof data.ekey === 'string' ? data.ekey : String(data.ekey)).trim();\n    if (!ekey && typeof data?.url === 'string') ekey = simpleGetQueryParam(data.url, 'ekey');\n    if (!ekey || !KW_DECRYPT_PROXY.url) return data?.url || '';\n    const rawUrl = typeof data.url === 'string' ? data.url : String(data.url);\n    try {\n        return `${KW_DECRYPT_PROXY.url}?${KW_DECRYPT_PROXY.urlParamName}=${encodeURIComponent(rawUrl)}&${KW_DECRYPT_PROXY.ekeyParamName}=${encodeURIComponent(ekey)}`;\n    } catch (e) {\n        return rawUrl;\n    }\n}\n\n// ==================== 缓存层 ====================\nconst cache = new Map();\nconst extraCache = new Map();\nconst CACHE_TTL = 6 * 60 * 60 * 1000;\nconst MAX_CACHE_SIZE = 500;\n\nfunction getCache(key) {\n    const entry = cache.get(key);\n    if (!entry) return null;\n    if (Date.now() - entry.time > CACHE_TTL) { cache.delete(key); return null; }\n    return entry.data;\n}\n\nfunction setCache(key, data) {\n    cache.set(key, { data, time: Date.now() });\n    if (cache.size > MAX_CACHE_SIZE) {\n        const first = cache.keys().next().value;\n        if (first) cache.delete(first);\n    }\n}\n\n// ==================== 网络接口层：各平台 URL 解析器 ====================\n\n/* ---- 酷狗（安妮代理） ---- */\nasync function resolveKgAnnie(info, quality) {\n    const hash = info.SQFileHash || info.HQFileHash || info.FileHash || info.hash || info.songmid;\n    if (!hash) throw new Error(MSG.missingKgHash);\n    const type = QUALITY_MAP.kg[quality] || '128k';\n    const resp = await httpFetch(buildUrl('kgAnnie', 'kgAnnie'), {\n        method: 'POST',\n        headers: { 'Content-Type': 'application/json' },\n        body: JSON.stringify({ type, musicInfo: { source: 'kg', hash } }),\n    });\n    if (resp.body?.code === 200 && resp.body?.data?.url) return resp.body.data.url;\n    throw new Error(resp.body?.message || `酷狗安妮获取失败(code:${resp.body?.code})`);\n}\n\n/* ---- QQ（安妮 vkeys） ---- */\nasync function resolveTxVkeys(info, quality) {\n    const mid = info.songmid;\n    if (!mid) throw new Error(MSG.missingTxMid);\n    const qc = QUALITY_MAP.tx[quality] || '6';\n    const resp = await httpFetch(`${buildUrl('txVkeys', 'txVkeys')}?mid=${mid}&quality=${qc}`);\n    if (resp.body?.code === 200 && resp.body?.data?.url) return resp.body.data.url;\n    throw new Error(resp.body?.message || `QQ vkeys获取失败(code:${resp.body?.code})`);\n}\n\n/* ---- 酷我（安妮 mobi） ---- */\nasync function resolveKwMobi(info, quality) {\n    const rid = info.rid || info.hash || info.songmid || info.id;\n    if (!rid) throw new Error(MSG.missingKwId);\n    const br = QUALITY_MAP.kw[quality];\n    if (!br) throw new Error(MSG.noKwQuality);\n    const params = {\n        f: 'web', user: '0',\n        source: 'kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk',\n        type: 'convert_url_with_sign', rid, br,\n    };\n    const resp = await httpFetch(`${buildUrl('kwMobi', 'kwMobi')}?${buildQuery(params)}`);\n    if (resp.body?.code === 200 && resp.body?.data?.url) return resp.body.data.url;\n    throw new Error(resp.body?.msg || `酷我mobi获取失败(code:${resp.body?.code})`);\n}\n\n/* ---- 网易（安妮 c.wwwweb.top） ---- */\nasync function resolveWyWeb(info, quality) {\n    const id = info.songmid || info.id || info.hash;\n    if (!id) throw new Error(MSG.missingWyId);\n    const level = QUALITY_MAP.wy[quality] || 'flac';\n    const resp = await httpFetch(buildUrl('wyWeb', 'wyWeb'), {\n        method: 'POST',\n        headers: { 'Content-Type': 'application/json' },\n        body: { source: 'wy', musicId: id, quality: level },\n    });\n    const b = resp.body;\n    if (b?.code === 200 && b?.url) return b.url;\n    throw new Error(b?.message || `网易web获取失败(code:${b?.code})`);\n}\n\n/* ---- 星海后端接口（多平台通用） ---- */\nasync function resolveXhBackend(platform, info, quality, baseUrl) {\n    const source = SOURCE_MAP[platform] || platform;\n    const params = { source, quality: quality || '' };\n    params.songmid = info.songmid || info.id || '';\n    params.name = info.name || '';\n    params.singer = info.singer || '';\n    params.albumName = info.albumName || info.album || '';\n    params.interval = info.interval || '';\n\n    if (platform === 'kg') {\n        const types = info._types || {};\n        params.mainHash = info.hash || '';\n        if (types[quality]?.hash) params.hash = types[quality].hash;\n        params.albumId = info.albumId || '';\n    }\n\n    const resp = await httpFetch(`${baseUrl}?${buildQuery(params)}`);\n    const data = resp.body;\n    if (data?.code === 200 && data?.url) {\n        if (platform === 'kw') return processKwEncryptedUrl(data, 'kw');\n        return data.url;\n    }\n    throw new Error(data?.msg || `星海后端获取失败(code:${data?.code})`);\n}\n\n/* ---- 星海 GD Studio（网易高音质） ---- */\nasync function resolveWyGdStudio(info, quality) {\n    const id = info.songmid || info.id || info.hash;\n    if (!id) throw new Error(MSG.missingWyId);\n    const br = GD_BR_MAP[quality] || '320';\n    const base = buildUrl('gdStudio', 'gdApi');\n    const url = `${base}?${URL_CONFIG.gdParams}&types=url&source=netease&id=${id}&br=${br}`;\n    const resp = await httpFetch(url);\n    if (resp.body?.url) return resp.body.url;\n    if (quality === 'hires' || quality === 'flac24bit') {\n        const fallbackUrl = `${base}?${URL_CONFIG.gdParams}&types=url&source=netease&id=${id}&br=740`;\n        const resp2 = await httpFetch(fallbackUrl);\n        if (resp2.body?.url) return resp2.body.url;\n    }\n    throw new Error(resp.body?.msg || 'GD Studio获取失败');\n}\n\n/* ---- 星海 ChKSz（网易 SVIP / QQ 高音质） ---- */\nasync function resolveWyChksz(info, quality) {\n    const apikey = CHKSZ_CONFIG.apikey;\n    if (!apikey) throw new Error(MSG.chkszNoKey);\n    const id = info.songmid || info.id || info.hash;\n    if (!id) throw new Error(MSG.missingWyId);\n    const level = CHKSZ_WY_LEVEL[quality];\n    if (!level) throw new Error(MSG.chkszWyNoQuality(quality));\n    const resp = await httpFetch(`${buildUrl('chksz', 'chkszWy')}?id=${id}&level=${level}&apikey=${encodeURIComponent(apikey)}`);\n    if (resp.body?.code === 200 && resp.body?.data?.url) return resp.body.data.url;\n    throw new Error(resp.body?.msg || 'ChKSz网易获取失败');\n}\n\nasync function resolveTxChksz(info, quality) {\n    const apikey = CHKSZ_CONFIG.apikey;\n    if (!apikey) throw new Error(MSG.chkszNoKey);\n    const mid = info.songmid || info.id;\n    if (!mid) throw new Error(MSG.missingQqMid);\n    const size = CHKSZ_TX_SIZE[quality];\n    if (!size) throw new Error(MSG.chkszTxNoQuality(quality));\n    const resp = await httpFetch(`${buildUrl('chksz', 'chkszTx')}?mid=${mid}&size=${size}&type=json&apikey=${encodeURIComponent(apikey)}`);\n    if (resp.body?.code === 200 && resp.body?.url) return resp.body.url;\n    throw new Error(resp.body?.msg || 'ChKSz QQ获取失败');\n}\n\n/* ---- 裤佬 QSVIP 搜索（主备域名自动回退） ---- */\nasync function searchQsVip(keywords, page = 1, pageSize = 30) {\n    if (!keywords) return { isEnd: true, list: [] };\n    const urls = [\n        `${buildUrl('qsVip', 'qsVip')}?act=search&keywords=${encodeURIComponent(keywords)}&page=${page}&pagesize=${pageSize}&type=music`,\n        `${buildUrl('qsVipFallback', 'qsVip')}?act=search&keywords=${encodeURIComponent(keywords)}&page=${page}&pagesize=${pageSize}&type=music`,\n    ];\n    let lastErr = null;\n    for (const url of urls) {\n        try {\n            const resp = await httpFetch(url);\n            const data = resp.body;\n            if (data?.code === 200 && Array.isArray(data?.data?.list)) {\n                const list = data.data.list.map((item) => ({\n                    id: item.id || '',\n                    songmid: item.id || '',\n                    hash: item.id || '',\n                    name: item.name || '',\n                    singer: item.singer || item.artist || '',\n                    albumName: item.albumName || item.album || '',\n                    duration: item.duration || 0,\n                    pic: item.pic || item.cover || '',\n                }));\n                const total = Number(data.data.total) || list.length;\n                return { isEnd: list.length < pageSize, list, total };\n            }\n            lastErr = new Error(data?.msg || MSG.searchError);\n        } catch (e) {\n            lastErr = e;\n        }\n    }\n    throw lastErr || new Error(MSG.searchFailed);\n}\n\n// ==================== 核心层：获取音乐 URL（按平台回退链） ====================\nconst BACKEND_PRIMARY = buildUrl('xhPrimary', 'backend');\nconst BACKEND_FALLBACK = buildUrl('xhFallback', 'backend');\n\nconst FALLBACK_CHAINS = {\n    wy: [\n        { name: 'ChKSz网易', fn: (info, q) => resolveWyChksz(info, q) },\n        { name: 'GD Studio', fn: (info, q) => resolveWyGdStudio(info, q) },\n        { name: 'c.wwwweb.top', fn: (info, q) => resolveWyWeb(info, q) },\n        { name: '星海后端', fn: (info, q) => resolveXhBackend('wy', info, q, BACKEND_PRIMARY) },\n        { name: '星海后端(备)', fn: (info, q) => resolveXhBackend('wy', info, q, BACKEND_FALLBACK) },\n    ],\n    tx: [\n        { name: 'ChKSz QQ', fn: (info, q) => resolveTxChksz(info, q) },\n        { name: 'vkeys QQ', fn: (info, q) => resolveTxVkeys(info, q) },\n        { name: '星海后端', fn: (info, q) => resolveXhBackend('tx', info, q, BACKEND_PRIMARY) },\n        { name: '星海后端(备)', fn: (info, q) => resolveXhBackend('tx', info, q, BACKEND_FALLBACK) },\n    ],\n    kw: [\n        { name: '星海后端', fn: (info, q) => resolveXhBackend('kw', info, q, BACKEND_PRIMARY) },\n        { name: '酷我mobi', fn: (info, q) => resolveKwMobi(info, q) },\n        { name: '星海后端(备)', fn: (info, q) => resolveXhBackend('kw', info, q, BACKEND_FALLBACK) },\n    ],\n    kg: [\n        { name: '酷狗安妮', fn: (info, q) => resolveKgAnnie(info, q) },\n        { name: '星海后端', fn: (info, q) => resolveXhBackend('kg', info, q, BACKEND_PRIMARY) },\n        { name: '星海后端(备)', fn: (info, q) => resolveXhBackend('kg', info, q, BACKEND_FALLBACK) },\n    ],\n    mg: [\n        { name: '星海后端', fn: (info, q) => resolveXhBackend('mg', info, q, BACKEND_PRIMARY) },\n        { name: '星海后端(备)', fn: (info, q) => resolveXhBackend('mg', info, q, BACKEND_FALLBACK) },\n    ],\n};\n\nasync function fetchMusicUrl(platform, info, quality) {\n    const actualQuality = mapQuality(quality, MUSIC_QUALITIES[platform] || ['128k', '320k', 'flac']);\n    const id = info.hash || info.songmid || info.id;\n    if (!id) throw new Error(MSG.missingSongId);\n\n    const chain = FALLBACK_CHAINS[platform];\n    if (!chain) throw new Error(MSG.unsupportedPlatform(platform));\n\n    const errors = [];\n    for (const provider of chain) {\n        try {\n            const url = await provider.fn(info, actualQuality);\n            if (typeof url === 'string' && /^https?:\\/\\//i.test(url.trim())) {\n                setCache(id, { provider: provider.name });\n                extraCache.set(id, { provider: provider.name });\n                return url.trim();\n            }\n            errors.push(`${provider.name}: ${MSG.invalidUrl}`);\n        } catch (e) {\n            errors.push(`${provider.name}: ${e.message}`);\n        }\n    }\n    throw new Error(MSG.allFailed(errors.join('; ')));\n}\n\n// ==================== 事件层：请求分发 ====================\non(EVENT_NAMES.request, async ({ action, source, info }) => {\n    if (!source || !PLATFORMS.includes(source)) throw new Error(MSG.unsupportedSource(source));\n\n    switch (action) {\n        case 'search': {\n            const keywords = info?.text || '';\n            const page = info?.page || 1;\n            const pageSize = info?.limit || 30;\n            return searchQsVip(keywords, page, pageSize);\n        }\n        case 'musicUrl': {\n            if (!info?.musicInfo || !info?.type) throw new Error(MSG.incompleteParams);\n            return fetchMusicUrl(source, info.musicInfo, info.type);\n        }\n        case 'lyric':\n            return { lyric: '', tlyric: '' };\n        case 'pic':\n            return null;\n        default:\n            throw new Error(MSG.unsupportedAction(action));\n    }\n});\n\n// ==================== 启动层（IIFE + 诊断日志） ====================\n(async () => {\n    const sources = {};\n    PLATFORMS.forEach((p) => {\n        sources[p] = {\n            name: PLATFORM_NAMES[p],\n            type: 'music',\n            actions: ['search', 'musicUrl', 'lyric', 'pic'],\n            qualitys: MUSIC_QUALITIES[p],\n        };\n    });\n    send(EVENT_NAMES.inited, { status: true, openDevTools: false, sources });\n\n    try {\n        console.log(`[${SCRIPT_NAME} ${SCRIPT_VERSION}] ${MSG.inited}`);\n        console.log(`[${SCRIPT_NAME}] 平台 ${PLATFORMS.length} 个: ${PLATFORMS.join(', ')}`);\n        console.log(`[${SCRIPT_NAME}] 动作 4 种: search / musicUrl / lyric / pic`);\n        console.log(`[${SCRIPT_NAME}] 回退链 ${Object.keys(FALLBACK_CHAINS).length} 组，接口合计 ${Object.values(FALLBACK_CHAINS).reduce((n, c) => n + c.length, 0)} 条`);\n        console.log(`[${SCRIPT_NAME}] ChKSz ${CHKSZ_CONFIG.apikey ? '已配置' : '未配置'}，酷我解密代理 ${KW_DECRYPT_PROXY.allowEncryptedLossless ? '已开启' : '未开启'}`);\n    } catch (e) {}\n})();\n" },
  ];

  // ---- 2.7.0：内置音源（洛雪 lx 格式的第三方音源脚本，直接编译进插件） --------
  // 以前要装「映匣」之类的插件、再读远端 tvbox 配置才有这些通道；现在脚本就在插件里，
  // 自己实现一个最小 lx 运行时（EVENT_NAMES / on / send / request / utils.buffer），
  // 播放时按「平台 → 通道」顺序问 musicUrl。
  // 2.8.0：通道按「音质优先」摆——先按无损问，谁给真无损用谁；都没有才退 320k。
  // 匹配仍然由本插件的 relayRanked 负责：先认出「同一条录音」，再让它换个地址。
  // 2.8.1：每平台按实测「先出真无损的那家」排前面，最多 4~5 条通道，
  // 免得一次播放扇出十几条请求互相抢带宽；星尘补 QQ/咪咕，非常刀补酷我的极高码率。
  var LX_ORDER = [
    ['qq', 'yuzhou'], ['qq', 'kulao'], ['qq', 'xingchen'], ['qq', 'anny'], ['qq', 'shiguang'],
    ['kg', 'xingchen'], ['kg', 'kulao'], ['kg', 'anny'], ['kg', 'yuzhou'], ['kg', 'xinghai'],
    ['netease', 'xingchen'], ['netease', 'xinghai'], ['netease', 'kulao'], ['netease', 'yuzhou'], ['netease', 'shiguang'], ['netease', 'anny'],
    ['kuwo', 'feichangdao'], ['kuwo', 'kulao'], ['kuwo', 'hyw'], ['kuwo', 'yuzhou'], ['kuwo', 'anny'],
    ['migu', 'xingchen'], ['migu', 'kulao'], ['migu', 'yuzhou'], ['migu', 'shiguang'],
  ];
  var LX_LABEL = { xinghai: '星海', hyw: 'HYW', anny: '安妮', yuzhou: '宇宙', shiguang: '拾光', xingchen: '星尘', feichangdao: '非常刀', kulao: '裤佬' };
  var LX_NAME = { netease: 'wy', qq: 'tx', kg: 'kg', kuwo: 'kw', migu: 'mg' };
  var LX_TIMEOUT_MS = 5600;      // 单通道预算：酷我无损要 3 秒，别再卡在 4.2s
  var LX_PROBE_MS = 2600;        // 拿到地址后验一下能不能播、有多重
  var LX_QUALITY_STEP_MS = 700;  // 无损还没回来时，多久后同时开 320k 那条腿
  var LX_LOW_KBPS = 64;          // 低于这个码率当「试听片段 / 死链」丢掉
  var LX_HI_KBPS = 600;          // 高于这个码率当无损（真 FLAC 都在 850+）
  var lxSlots = null;
  var lxBootTask = null;

  /** lx 运行时里的 request：转给宿主的 net.fetch，形状按 lx 约定回 (err, {statusCode, headers, body}) */
  function lxHostRequest(url, options, callback) {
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
      callback(null, { statusCode: r.status, statusMessage: '', headers: {}, body: r.text || '' });
    })['catch'](function (e) {
      if (callback) callback(e || new Error('network'), null);
    });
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
      },
      on: function (ev, fn) {
        if (ev === 'request' && cur) cur.handler = fn;
      },
      send: function (ev, data) {
        if (ev === 'inited' && cur) cur.inited = data;
      },
    };
    try { globalThis.lx = rt; } catch (eLx0) { }
    for (var i = 0; i < LX_BUNDLE.length; i++) {
      var def = LX_BUNDLE[i];
      if (!def || !def.src) continue;
      var slot = { id: def.id, label: def.label, handler: null, inited: null, sources: [] };
      slots[def.id] = slot;
      cur = slot;
      try {
        (new Function(def.src))();
      } catch (eB2) {
        try { coda.log.warn('内置源：' + def.label + ' 启动失败（' + String((eB2 && eB2.message) || eB2).slice(0, 40) + '）'); } catch (eB3) { }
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
  async function lxProbeDetail(url, tmo) {
    var budget = Math.max(900, Math.min(Number(tmo) || LX_PROBE_MS, LX_PROBE_MS));
    var seen = 0;
    try {
      var head = await relayFetch(url, { method: 'HEAD', timeout: budget });
      if (head.status >= 200 && head.status < 400) return { ok: true, status: head.status, url: url };
      seen = head.status || 0;
      if (head.status && head.status !== 405 && head.status !== 403) {
        return { ok: false, status: head.status, url: url };
      }
    } catch (eH) { }
    try {
      var got = await relayFetch(url, {
        method: 'GET',
        headers: { 'Range': 'bytes=0-1023', 'Accept': '*/*', 'User-Agent': RELAY_UA_PLAYER },
        timeout: budget,
      });
      if (got.status >= 200 && got.status < 400) return { ok: true, status: got.status, url: url };
      seen = got.status || seen;
    } catch (eG) { }
    return { ok: false, status: seen, url: url };
  }
  function lxProbe(url, tmo) {
    return lxProbeDetail(url, tmo).then(function (r) { return !!(r && r.ok); });
  }
  /** 依次试候选形态，返回第一个真的能播的地址 */
  async function lxPickPlayable(raw, tmo) {
    var list = lxUrlVariants(raw);
    if (!list.length) return '';
    for (var i = 0; i < list.length; i++) {
      if (await lxProbe(list[i], tmo)) return list[i];
    }
    return '';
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
      var head = await relayFetch(url, { method: 'HEAD', timeout: budget });
      if (head.status >= 200 && head.status < 400) {
        out.ok = true;
        out.bytes = Number(head.length) || 0;
        if (out.bytes) return out;
      } else if (head.status && head.status !== 403 && head.status !== 405) {
        return out;
      }
    } catch (eH) { }
    try {
      var got = await relayFetch(url, { method: 'GET', headers: { 'Range': 'bytes=0-2047' }, timeout: budget });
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
  async function lxAsk(chName, cand, type, tmo, durSec) {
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
      if (st === 400 || st === 404 || st === 410 || st === 451) throw new Error(label + '地址被拒 ' + st);
      var vs = lxUrlVariants(raw);
      url = vs[0] || '';
      unverified = true;
      try { coda.log.info('内置源：' + label + ' 给的地址没验过（' + url.slice(0, 48) + '）'); } catch (eV) { }
    }
    if (!url) throw new Error(label + '没地址');
    // 量一下这份文件有多重，判断它到底是无损还是 320k
    var meta = { ok: unverified, bytes: 0 };
    if (!unverified) meta = await lxMeta(url, Math.min(budget, LX_PROBE_MS));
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

  function altOrder() {
    if (!altDemote) return LX_ORDER;
    // 3.4.4：上一条死链是谁给的，谁就排到最后——同一家再给一次多半还是同一批死签名
    var out = [], tail = [];
    for (var i = 0; i < LX_ORDER.length; i++) {
      var ent = LX_ORDER[i];
      if (ent && ent[1] === altDemote) tail.push(ent);
      else out.push(ent);
    }
    return out.concat(tail);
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

  // 2.8.0：通道表扩到四个内置脚本；每个通道只负责「给地址」，挑哪条由 altStream 决定
  var altChannels = {
    xinghai: function (cand, type, tmo, dur) { return lxAsk('xinghai', cand, type, tmo, dur); },
    hyw: function (cand, type, tmo, dur) { return lxAsk('hyw', cand, type, tmo, dur); },
    anny: function (cand, type, tmo, dur) { return lxAsk('anny', cand, type, tmo, dur); },
    yuzhou: function (cand, type, tmo, dur) { return lxAsk('yuzhou', cand, type, tmo, dur); },
    shiguang: function (cand, type, tmo, dur) { return lxAsk('shiguang', cand, type, tmo, dur); },
    xingchen: function (cand, type, tmo, dur) { return lxAsk('xingchen', cand, type, tmo, dur); },
    feichangdao: function (cand, type, tmo, dur) { return lxAsk('feichangdao', cand, type, tmo, dur); },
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
  async function altStream(cand, deadline, wantHi, want, wantTier) {
    var platform = cand && cand.provider;
    if (platform !== 'netease' && platform !== 'qq' && platform !== 'kuwo' && platform !== 'kg' && platform !== 'migu') return null;
    var id = String((cand && cand.id) || '');
    if (!id) return null;
    var order = altOrder();
    var jobs = [];
    for (var i = 0; i < order.length; i++) {
      var ent = order[i];
      if (!ent || ent[0] !== platform) continue;
      var ch = ent[1];
      if (!altChannels[ch] || jobs.indexOf(ch) >= 0) continue;
      jobs.push(ch);
    }
    if (!jobs.length) return null;
    var durSec = Math.max(30, Math.round(Number((cand && cand.ms) || 0) / 1000) || 240);
    var best = null, pending = 0, done = false, phase2 = false, phase3 = false;
    var lowTimer = null, lowTimer2 = null, tick = null, goodSince = 0;

    return await new Promise(function (resolve) {
      var cleanup = function () {
        try { if (lowTimer) clearTimeout(lowTimer); } catch (e1) { }
        try { if (lowTimer2) clearTimeout(lowTimer2); } catch (e1b) { }
        try { if (tick) clearInterval(tick); } catch (e2) { }
      };
      var finish = function () { if (done) return; done = true; cleanup(); resolve(best); };
      var take = function (hit) {
        if (!hit || !hit.url) return;
        if (!best || altRank(hit.tier) > altRank(best.tier) ||
          (altRank(hit.tier) === altRank(best.tier) && (hit.kbps || 0) > (best.kbps || 0))) {
          best = hit;
          altLastBy = hit.ch;
        }
        if (best && altHi(best.tier)) finish();
      };
      var fire = function (ch, type) {
        pending++;
        var left = Math.max(900, Math.min(LX_TIMEOUT_MS, deadline - Date.now()));
        try {
          altChannels[ch](cand, type, left, durSec).then(function (hit) {
            pending--;
            // 24-bit 那条腿出来的流按用户选的档回标（Hi-Res / 母带），
            // 否则宿主会把 ✓ 打在「无损」那行上，母带永远选不中。
            if (hit && type === 'flac24bit' && hit.tier === 'lossless') hit.tier = wantTier || 'jymaster';
            take(hit);
            if (!done && pending <= 0) finish();
          }, function (errA) {
            pending--;
            altWhy[ALT_LABEL[ch] || ch] = altFailReason(errA);
            if (!done && pending <= 0) finish();
          });
        } catch (eF) {
          pending--;
          if (!done && pending <= 0) finish();
        }
      };

      var firstType = want === 'flac24bit' ? 'flac24bit'
        : want === '128k' ? '128k'
        : want === '320k' ? '320k' : 'flac';
      jobs.forEach(function (ch) { fire(ch, firstType); });
      if (wantHi && firstType !== '320k') {
        // 无损那条腿可能要等 3 秒（酷我），先让 320k 兜底跑起来，最后仍按音质挑
        lowTimer = setTimeout(function () {
          if (done || phase2) return;
          phase2 = true;
          jobs.forEach(function (ch) { if (!done) fire(ch, '320k'); });
          // 3.8.5：第三腿 128k。港区冷门曲这几家经常只在中低档给地址
          //（真机：咪咕《皇后大道东》暗夜 · flac 三家全拒，320k 也空手），
          // 128k 几乎是它们最后还肯给的档位——听感差一点总比「无法播放」强。
          lowTimer2 = setTimeout(function () {
            if (done || phase3) return;
            phase3 = true;
            jobs.forEach(function (ch) { if (!done) fire(ch, '128k'); });
          }, LX_QUALITY_STEP_MS);
        }, LX_QUALITY_STEP_MS);
      }
      // 已经有 320k 到手、无损还在路上时，最多再等 900ms
      tick = setInterval(function () {
        if (done) return;
        if (best && !altHi(best.tier)) {
          if (!goodSince) goodSince = Date.now();
          if (Date.now() - goodSince > 900) finish();
        }
        if (Date.now() > deadline + 200) finish();
      }, 100);
      if (!jobs.length) finish();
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
    var out = String(s || '').toLowerCase();
    out = out.replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】|\{[^}]*\}/g, ' ');
    out = out.replace(/[\s\-_·・.,，。:：;；!！?？'"“”‘’~～`^&/\\|+=*%#@()\[\]{}<>]+/g, ' ');
    return out.replace(/\s+/g, ' ').trim();
  }
  function yxCompact(s) { return yxNorm(s).replace(/\s+/g, ''); }

  /** 不剥括号的原名：给「歌手对不上」的严格档用 */
  function yxRawTitle(s) {
    return String(s || '').toLowerCase().replace(/[\s\-_·・.,，。:：;；!！?？'"“”‘’~～^&\/\\|+=*%#@]+/g, '');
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
    var url = 'https://search.kuwo.cn/r.s?all=' + encodeURIComponent(query) +
      '&ft=music&itemset=web_2013&client=kt&pn=0&rn=15&rformat=json&encoding=utf8';
    var r = await relayFetch(url, {
      timeout: Math.max(800, Math.min(3500, left)),
      headers: { 'User-Agent': RELAY_UA_IOS, 'Referer': 'http://www.kuwo.cn/' },
    });
    var text = String(r.text || '');
    var j = r.json;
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
    if (!hit) coda.log.info('取流: 《' + want.title + '》认出 ' + cands.length + ' 条，通道没给地址（' + (note.why || '超时') + '）');
    return hit;
  }

  /** 把映匣的命中包成和第三方通道一样的形状，好让两者直接抢答 */
  function yxWrap(h) {
    return {
      cand: {
        provider: h.platform, id: h.cand.id, title: h.cand.title,
        artists: h.cand.artists || [], ms: h.cand.ms || 0,
        lenient: false, coverOnly: false,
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
  async function wyResolve(want, deadline, quality) {
    if (!want || !want.title) return null;
    var wq = qualityWant(quality);
    var br = wq === '128k' ? 128000 : 320000;
    var arts = want.artists || [];
    var queries = [want.title + (arts[0] ? (' ' + arts[0]) : '')];
    if (arts.length) queries.push(want.title);
    var picks = [];
    for (var i = 0; i < queries.length; i++) {
      if (deadline - Date.now() < 700) break;
      var rows = [];
      try { rows = await yxSearchNetease(queries[i], Math.min(1800, Math.max(700, deadline - Date.now()))); }
      catch (eS) { rows = []; }
      picks = yxRank([rows], want);
      if (picks.length) break;
    }
    if (!picks.length) return null;
    for (var p = 0; p < picks.length && p < 2; p++) {
      if (deadline - Date.now() < 600) break;
      var got = null;
      try { got = await wyUrlOf(picks[p].id, br, deadline); } catch (eU) { got = null; }
      if (got) {
        return {
          url: got.url, cand: picks[p], channel: 'wy',
          quality: got.br >= 300000 ? 'exhigh' : 'standard',
          format: 'mp3', bitrate: got.br,
        };
      }
    }
    return null;
  }

  /** 包成和别家通道一样的形状，好直接进抢答队列 */
  function wyWrap(h) {
    return {
      cand: {
        provider: 'netease', id: h.cand.id, title: h.cand.title,
        artists: h.cand.artists || [], ms: h.cand.ms || 0,
        lenient: false, coverOnly: false,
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
   * 3.2.0：多个源一起抢地址，按音质定案（无损 > 320k > 128k）。
   * 以前只有「自家地址 vs 内置源」两家在抢，映匣只能等它们全挂才上场；
   * 现在映匣也是选手之一，谁先给出高音质用谁。
   */
  async function raceSources(pros, graceMs) {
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
      if (best >= 3) break;                       // 无损到手，不再等别家
      if (allDone) break;
      if (any && Date.now() - t0 >= graceMs) break;   // 先有低音质，最多再等 grace 看有没有无损
      if (Date.now() - t0 >= graceMs + 3400) break;
      await relaySleep(60);
    }
    try { await Promise.race([Promise.all(ps), relaySleep(400)]); } catch (e) { }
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

  async function relayAltPass(cands, deadline, quality) {
    if (!cands || !cands.length) return null;
    var want = qualityWant(quality);
    var wantHi = want !== '320k' && want !== '128k';
    // 24-bit 一律回标母带：菜单里只留了母带那一行，回标 hires 会让 ✓ 悬空
    var wantTier = 'jymaster';
    // 拿到不低于所选档的流就收，别为了找更好的再耗三条候选
    var wantRank = want === '128k' ? 1 : (want === '320k' ? 2 : 3);
    var list = cands.slice(0, 4);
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
        try { p = altStream(cand, deadline, wantHi, want, wantTier); } catch (e0) { p = null; }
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
      startOne();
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
              : cand.provider === 'ytm' ? await ytmStream(cand, tmo)
              : await miguStream(cand, tmo);
          } catch (e) { stream = null; }
          if (stream && stream.url) {
            // 3.1.2：文件明显不够整首长度 → 广告/试听片段，换下一条候选
            var shortSec = relayShortSecs(stream, trackMs);
            if (shortSec) {
              try {
                coda.log.info('relay: ' + relayProviderName(cand.provider) + ' 只给 ' + shortSec + 's（曲目 ' +
                  Math.round((Number(trackMs) || 0) / 1000) + 's），当广告/片段跳过');
              } catch (eSh) { }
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
  async function relayRankedCached(item) {
    var id = keyOf(item);
    var hit = id ? relayRankCache[id] : null;
    if (hit && Date.now() - hit.at < RELAY_RANK_MS) {
      relayLastCover = hit.cover || '';
      relayLastVariants = hit.variants || '';
      relayLastTitleWhy = hit.titleWhy || '';
      relayLastClose = hit.close || '';
      return hit.rows;
    }
    var rows = await relayRanked(item);
    if (id && rows && rows.length) {
      if (Object.keys(relayRankCache).length > 200) relayRankCache = {};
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

  /**
   * 3.4.4：缓存里的地址还活着吗？
   * 刚取到的（20 秒内）直接放行，别为每次重播多花一次往返；
   * 过期的当场按播放器身份叩一下，叩不动就返回 false，让上层清缓存重取。
   */
  async function relayCachedAlive(entry) {
    if (!entry || !entry.value || !entry.value.url) return true;
    if (Date.now() - (entry.urlAt || entry.at || 0) <= RELAY_REPROBE_MS) return true;
    var pick = await lxProbeDetail(entry.value.url, 1800);
    if (pick && pick.ok) {
      entry.urlAt = Date.now();
      return true;
    }
    relayDeadStatus = (pick && pick.status) || 0;
    return false;
  }

  async function relayResolve(item, quality) {
    var id = keyOf(item);
    var title = String((item && item.title) || '');
    if (!title) return null;
    relayMissBy = {};
    altWhy = {};
    altLastBy = '';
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
    var retryAsk = !!(ck && lastAsk && (nowAsk - lastAsk) > 3000 && (nowAsk - lastAsk) < RELAY_OK_MS);
    if (retryAsk && !cached && id && relayHiCache[id]) {
      // 母带档的地址也可能只存在 hi 缓存里
      cached = { at: relayHiCache[id].at, urlAt: relayHiCache[id].urlAt, value: relayHiCache[id].value };
    }
    if (retryAsk && cached && cached.value) {
      coda.log.warn('relay: 同一首要了两次（宿主切档/重试），换一家通道重取', title);
      altDemote = cached.value.ch || '';
      try { delete relayCache[ck]; } catch (eRA) { }
      relayCacheCount = Math.max(0, relayCacheCount - 1);
      if (id && relayHiCache[id] && relayHiCache[id].value === cached.value) {
        try { delete relayHiCache[id]; } catch (eRA2) { }
      }
      cached = null;
    }
    // 母带档：先看这首曲有没有现成的 24bit 地址（上一步在无损档取到的那条就是它）
    if (!cached && id && qualityWant(quality) === 'flac24bit') {
      var hi = relayHiCache[id];
      if (hi && Date.now() - hi.at < RELAY_OK_MS && hi.value && (!hi.value.cover || relayCoverOn())) {
        if (await relayCachedAlive(hi)) {
          coda.log.info('relay: 命中缓存（同曲 24bit 复用）', title);
          return hi.value;
        }
        coda.log.warn('relay: 同曲 24bit 地址已失效（' + relayDeadNote() + '），换通道重取', title);
        altDemote = hi.value.ch || '';
        try { delete relayHiCache[id]; } catch (eHi) { }
      }
    }
    if (cached && Date.now() - cached.at < (cached.value ? RELAY_OK_MS : RELAY_MISS_MS)) {
      if (cached.value && (!cached.value.cover || relayCoverOn())) {
        if (await relayCachedAlive(cached)) {
          coda.log.info('relay: 命中缓存', title);
          return cached.value;
        }
        // 3.4.4：缓存里的地址是一具死尸（酷我/QQ 的签名会自己烂掉），
        // 宿主切音质、重播都会照旧拿到它，于是每次都「音质切换失败」。
        // 这里当场判死：清缓存、把这家通道排到最后，重新走一遍搜索取流。
        coda.log.warn('relay: 缓存里的地址已失效（' + relayDeadNote() + '），换通道重取', title);
        altDemote = cached.value.ch || '';
        try { delete relayCache[ck]; } catch (eDel) { }
        relayCacheCount = Math.max(0, relayCacheCount - 1);
        if (id && relayHiCache[id] && relayHiCache[id].value === cached.value) {
          try { delete relayHiCache[id]; } catch (eDel2) { }
        }
        cached = null;
      } else if (!cached.value) return null;
      // 缓存里是翻唱、开关已经关了 → 当没命中，重新按当前开关算
    }

    var want = relayWant(item);
    if (!want) return null;
    var tRank = Date.now();
    // 2.5.1：映匣的「认录音」跟自家搜索同时起跑。以前是自家候选全挂才开搜，真机日志里
    // 等于「搜索 828ms + 取流 807ms」，比自定义音源晚 0.3 秒出结果，宿主早用别人的源定案了，
    // 兜底永远白干。现在两边并行，结果仍然只在自家全挂、原站也不给地址时才采用。
    // 2.7.0：远端映匣那份兜底不再跑（宿主里一堆插件会抢，而且它的配置域名常被封）。
    // 换成插件内置的星海 / HYW / 安妮，候选一认出来就并行问地址。
    var ranked = await relayRankedCached(item);
    var rankMs = Date.now() - tRank;

    // 原版候选先抢，全挂了才轮到同曲录音：它永远不许抢在原版前面出声。
    // 1.6.9：以前这里按「前 8 条」截断，原版候选一多（网易云一次能给 8 条试听）
    // 就把排在后面的模糊候选全切掉了，档位等于白开。现在两类各自取前几条。
    // 两类各取前几条——原版、模糊同曲（3.9.0 起没有「同曲替身」这一档了）
    var originals = [], covers = [];
    for (var rk = 0; rk < ranked.length; rk++) {
      var c1 = ranked[rk].cand;
      if (!c1) continue;
      if (c1.coverOnly) {
        if (covers.length < 3) covers.push(c1);
      } else if (originals.length < 4) {
        originals.push(c1);
      }
      if (originals.length >= 4 && covers.length >= 3) break;
    }
    var value = null;
    var tStream = Date.now();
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
    var ownP = relayFirstStream(originals.slice(0, 4), tStream + RELAY_STREAM_BUDGET_MS, want.ms);
    // 内置源：候选刚认出来就并行问，不排到自家搜完之后（自家那条 VIP/风控经常要等满 2.6s）
    var lxP = null;
    try {
      lxP = relayAltPass(originals, tStream + RELAY_STREAM_BUDGET_MS + 2600, quality);
    } catch (eLxP) { lxP = null; }
    // 3.7.0：网易云直连也上同一条赛道——它给的是 320k 直链、不用中转，比七个 lx 源更快落到 320k
    var wyP = null;
    try {
      wyP = wyResolve({ title: title, artists: yxNames, ms: want.ms },
        Math.max(tStream + RELAY_STREAM_BUDGET_MS, Date.now() + 2400), quality)
        .then(function (h) { return h ? wyWrap(h) : null; })
        .catch(function () { return null; });
    } catch (eWy0) { wyP = null; }
    var hits = null;
    if (lxP || yxP || wyP) {
      // 2.8.0：自家地址和内置源并行，但按音质定案（128k 不抢无损）；3.2.0 起映匣也在这条赛道上
      var racers = [ownP];
      if (lxP) racers.push(lxP);
      if (yxP) racers.push(yxP);
      if (wyP) racers.push(wyP);
      hits = await raceSources(racers, 1100);
    } else {
      hits = await ownP;
    }
    if (!hits) {
      // 2.4.25：原站认得出这条录音却不给地址（VIP 独占/锁区/风控）时，拿它的 id
      // 去问第三方解析通道。匹配没变，只是把同一条录音换成一条能播的地址。
      hits = await relayAltPass(originals, Math.min(Date.now() + 3200, tStream + RELAY_STREAM_BUDGET_MS + 2600), quality);
    }
    if (!hits && covers.length) {
      // 2.4.12：外区先空出 1.2 秒。宿主是并行问一圈的（内置平台 + 第三方脚本），
      // 我们秒回「同曲他人录音」会把它正在解析的正版挤掉（日志里 race winner=official、
      // 播放条标「模糊」就是这么来的）。国区/港区自家有源，不空这一秒。
      try {
        var sfW = sfNowSync();
        if (relayFuzzyOn() && sfW && !/^(cn|hk)$/.test(sfW)) {
          await new Promise(function (r) { setTimeout(r, 1200); });
          coda.log.warn('relay: 外区原版无地址，先让第三方音源试 1.2s，再用模糊');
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
          coda.log.warn('内置源：《' + want.title + '》→ ' + relayProviderName(cand.provider) + ' ' + hits.viaAlt +
            '《' + cand.title + '》· ' + (stream.quality === 'jymaster' ? '母带 24bit' : stream.quality === 'hires' ? 'Hi-Res 24bit' : stream.quality === 'lossless' ? '无损' : stream.quality === 'exhigh' ? '320k' : stream.quality === 'standard' ? '128k' : stream.quality) +
            (hits.kbps ? (' ' + hits.kbps + 'kbps') : '') +
            ' · ' + ((Date.now() - tRank) / 1000).toFixed(1) + 's');
        } catch (eLg) { }
      }
      if (cand.coverOnly) {
        coda.log.warn('relay: 原版无源，按「模糊」接了同曲录音（不是本尊）', cand.title, '|', cand.artists.join('/'),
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
      coda.log.warn('relay 用时：搜索 ' + rankMs + 'ms · 取流 ' + streamMs + 'ms（候选 ' + ranked.length +
        ' · 跨区标题 ' + (relayLastVariants || '无') + zeroNote + '）');
    } catch (e0) { }

    
    altDemote = '';   // 3.4.4：降级只管这一轮，别渗到别的歌
    if (ck) {
      if (relayCacheCount > 400 && !relayCache[ck]) {
        relayCache = {};
        relayCacheCount = 0;
      }
      if (!relayCache[ck]) relayCacheCount++;
      relayCache[ck] = { at: Date.now(), urlAt: Date.now(), value: value };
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
      coda.log.info(ranked.length
        ? ('relay: 找到 ' + ranked.length + ' 个同曲候选，但没有可播地址（' + (missNote || '版权独占或风控') + '）' + qqHint)
        : ('relay: 网易云 / 咪咕 / 酷我 / 酷狗都没有这条录音' +
          (relayLastCover ? ('；平台上只有翻唱/他人同名曲（' + relayLastCover +
            '），署名不是本尊，不放') : '') +
          (relayLastClose ? ('；标题沾边被拒：' + relayLastClose) : '')), title);
    }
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
  function krcDecode(b64) {
    var raw = b64Bytes(b64);
    if (raw.length < 12) return '';
    if (!(raw[0] === 0x6b && raw[1] === 0x72 && raw[2] === 0x63 && raw[3] === 0x31)) return '';
    var body = raw.slice(4);
    var plain = new Array(body.length);
    for (var i = 0; i < body.length; i++) plain[i] = body[i] ^ KRC_KEY[i % 16];
    var u8 = zlibInflate(plain);
    var s = '';
    var chunk = [];
    for (var j = 0; j < u8.length; j++) {
      var b = u8[j];
      if (b < 0x80) chunk.push(b);
      else if (b >= 0xc0 && b < 0xe0 && j + 1 < u8.length) {
        chunk.push(b, u8[++j]);
      } else if (b >= 0xe0 && j + 2 < u8.length) {
        chunk.push(b, u8[++j], u8[++j]);
      } else if (b >= 0xf0 && j + 3 < u8.length) {
        chunk.push(b, u8[++j], u8[++j], u8[++j]);
      } else chunk.push(0xef, 0xbf, 0xbd);
    }
    for (var q = 0; q < chunk.length; q++) s += '%' + ('0' + chunk[q].toString(16)).slice(-2);
    try { return decodeURIComponent(s); } catch (e) { return ''; }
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
  var QS_HEADERS = { 'User-Agent': RELAY_UA_IOS, 'Referer': 'https://music.douyin.com/' };
  var QS_MISS_MS = 20 * 60 * 1000;   // 没拿到完整词 = 20 分钟内不再问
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
    var queries = [];
    if (artist) queries.push(name + ' ' + artist);
    queries.push(name);

    var pool = [], used = 0;
    for (var qi = 0; qi < queries.length; qi++) {
      if (used && pool.length >= 6) break;        // 第一句已经够挑，别多打一次
      var kw = String(queries[qi] || '').trim();
      if (!kw) continue;
      used++;
      var r = await relayFetch(QS_SEARCH_API + '?keyword=' + encodeURIComponent(kw) +
        '&search_type=music&limit=20&real_offset=0&search_source=qishui', { timeout: tmo, headers: QS_HEADERS });
      var list = ((((r || {}).json || {}).data || {}).list) || [];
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
    if (!pool.length) { qsMiss[ck] = Date.now(); return null; }

    // 曲长吻合优先（汽水库里的片段版特别多，不卡时长一定挑错）
    var wantSec = wantMs ? wantMs / 1000 : 0;
    var wantKeys = relayKeys(name);
    var scored = [];
    for (var pi = 0; pi < pool.length; pi++) {
      var c = pool[pi];
      var hit = relayKeyHit(wantKeys, relayKeys(c.title));
      if (!hit) continue;
      var gap = (wantSec > 0 && c.secs > 0) ? Math.abs(c.secs - wantSec) : 0;
      if (wantSec > 0 && c.secs > 0 && gap > 3.5) continue;
      scored.push({ c: c, hit: hit, gap: gap });
    }
    scored.sort(function (a, b) {
      if (a.hit !== b.hit) return a.hit === 'exact' ? -1 : 1;
      return a.gap - b.gap;
    });

    for (var si = 0; si < scored.length && si < 3; si++) {
      var cand = scored[si].c;
      var ref = wantSec > 0 ? wantSec : cand.secs;
      var tr = await relayFetch(QS_TRACK_API + '?track_id=' + encodeURIComponent(cand.id) + '&device_platform=web',
        { timeout: tmo, headers: QS_HEADERS });
      var lyr = (((tr || {}).json || {}).lyric) || {};
      var got = null;
      try { got = qishuiLyric(lyr.content || ''); } catch (eQs) { got = null; }
      if (!got || !got.lrc) continue;
      var meta = lrcMeta(got.lrc);
      if (!meta || meta.count < 3) continue;
      // 片段版：时间轴只铺到一半就没了；拼接版：尾巴超出整曲一大截
      if (ref > 30000 && meta.last < ref * 1000 * 0.75) continue;
      if (ref > 30000 && meta.last > ref * 1000 + 8000) continue;
      return got;
    }
    qsMiss[ck] = Date.now();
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

  /** Apple 自己的 catalog 词（TTML→LRC）；没词/没权限返回 null，绝不抛给宿主 */
  async function amCatalogLyric(item, id) {
    var sf = await storefront();
    // 资料库曲目（i.xxx）必须换成 catalog id 才能取词：
    // /v1/me/library/songs/{id}/lyrics 是 400 40008「No relationship found matching 'lyrics'」
    var target = catalogIdOf(item);
    if (!target) target = /^i\./.test(id) ? await libraryCatalogId(id) : id;
    if (!target) return null;
    var lq = { extend: 'ttmlLocalizations' };
    var lang = (item && (item.lang || item.language)) || '';
    if (lang) lq.l = lang;   // 不指定就下发原语言，翻译交给宿主
    // 8 秒拿不到词就交给跨源兜底，别把 20 秒的调用预算全耗在 AM 上
    // 2.4.26：锁国区时先要国区那份词（同一首曲目国区有词才给），国区没有这条再回内容区
    var lyrChain = (detailLockOn() && sf !== CN_SF) ? [CN_SF, sf] : [sf];
    var json = null;
    for (var lc = 0; lc < lyrChain.length && !json; lc++) {
      try {
        json = await api('/v1/catalog/' + lyrChain[lc] + '/songs/' + target + '/lyrics', { query: lq, timeout: 8000 });
      } catch (eLy) {
        if (lc === lyrChain.length - 1) throw eLy;
      }
    }
    var row = (json && json.data && json.data[0]) || null;
    var ttml = (row && row.attributes && row.attributes.ttml) || '';
    var parsed = ttmlLyrics(ttml);
    if (!parsed || !parsed.lrc) return null;
    try { coda.log.warn('歌词：' + String(item && item.title || '') + ' 走 AM（catalog ' + target + (parsed.yrc ? ' · 逐字' : '') + '）'); } catch (e7) { }
    // 有词级时间轴就把 yrc 一起交上去，宿主据此做逐字高亮
    return parsed.yrc ? { lrc: parsed.lrc, yrc: parsed.yrc } : { lrc: parsed.lrc };
  }

  /** AM 曲目 → 同一条录音的歌词；找不到返回 null（咪咕没有可用的歌词接口） */
  async function relayLyric(item) {
    var id = keyOf(item);
    var cached = id ? relayLyricCache[id] : null;
    if (cached && Date.now() - cached.at < (cached.value ? RELAY_LYR_OK_MS : RELAY_LYR_MISS_MS)) {
      return cached.value;
    }
    // 宿主等 getLyrics 只有 20 秒，整条链路压在 RELAY_LYR_BUDGET_MS 内，
    // 宁可这次没词也别把调用拖到超时（超时一样没词，还白占队列）。
    var started = Date.now();
    var left = function () {
      return Math.max(1500, RELAY_LYR_BUDGET_MS - (Date.now() - started));
    };
    var picked = id ? relayPicked[id] : null;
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
      try { coda.log.warn('歌词：' + String(picked.title || '') + ' 的候选词都不合用（' + why + '），这次不出词'); } catch (e99) { }
    }
    try {
      var who = picked ? (relayProviderName(picked.provider) + (picked.coverOnly ? (picked.coverFuzzy ? ' 模糊' : ' 模糊·近似') : '')) : '本平台';
      coda.log.warn('歌词：' + String((picked && picked.title) || (item && item.title) || '') +
        ' · 按 ' + who + ' 找词 → ' +
        (value ? ('命中（' + tried + ' 次尝试 · ' + srcNote + '）')
          : ('没找到（' + tried + ' 次尝试' + (why ? ' · ' + why : '') + '）')) +
        ' · 用时 ' + (Date.now() - started) + 'ms');
    } catch (e0) { }
    if (id) {
      if (relayLyricCacheCount > 300 && !relayLyricCache[id]) {
        relayLyricCache = {};
        relayLyricCacheCount = 0;
      }
      if (!relayLyricCache[id]) relayLyricCacheCount++;
      relayLyricCache[id] = { at: Date.now(), value: value };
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

  function searchCacheTrim() {
    var keys = Object.keys(searchCache);
    if (keys.length <= SEARCH_CACHE_MAX) return;
    keys.sort(function (a, b) { return (searchCache[a].at || 0) - (searchCache[b].at || 0); });
    for (var i = 0; i < keys.length - SEARCH_CACHE_MAX; i++) delete searchCache[keys[i]];
  }

  function emptySearchBlocks() {
    return { songs: [], albums: [], artists: [], playlists: [] };
  }

  /** 拿四类结果（已按 limit/offset 切好）；失败给过期缓存或空块，绝不抛给宿主 */
  async function catalogSearchAll(term, limit, offset) {
    // 空词直接回空：接口必回 400，白打一次还会在日志里刷一条失败
    var kw = String(term == null ? '' : term).trim();
    if (!kw) return emptySearchBlocks();
    var sf = await storefront();
    var key = sf + '|' + kw + '|' + limit + '|' + offset;
    var hit = searchCache[key];
    var now = Date.now();
    if (hit && now - hit.at < SEARCH_TTL_MS) return hit.blocks;
    try {
      var json = await api('/v1/catalog/' + sf + '/search', {
        query: {
          term: kw,
          types: 'songs,albums,artists,playlists',
          limit: String(limit),
          offset: String(offset),
        },
      });
      var r = (json && json.results) || {};
      var blocks = {
        songs: (r.songs && r.songs.data) || [],
        albums: (r.albums && r.albums.data) || [],
        artists: (r.artists && r.artists.data) || [],
        playlists: (r.playlists && r.playlists.data) || [],
      };
      searchCache[key] = { at: now, blocks: blocks };
      searchCacheTrim();
      return blocks;
    } catch (e) {
      var why = (e && e.message) || '请求失败';
      if (hit) {
        coda.log.warn('AM 搜索：' + term + ' 取数失败，先给上次的结果（' + why + '）');
        return hit.blocks;
      }
      coda.log.warn('AM 搜索：' + term + ' 取数失败，返回空列表（' + why + '）');
      return emptySearchBlocks();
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
            try { coda.log.warn('AM 分类页：' + (shelves0[idx0].title || norm) + ' ' + shelves0[idx0].items.length + ' 条（完整）'); } catch (eSl) { }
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
            coda.log.warn('AM 登录后取资料失败，先用默认名：', e && e.message);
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
              coda.log.warn('AM 会员：宿主传来空账号标识，会员状态无法判断（仍会显示未知）');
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
          var items = rows.map(song);
          // 搜索接口的 songs 不带 relationships（带 include 也不给），专辑和艺人 id 是空的。
          // 用一次 ids 批量补全，跨源匹配（尤其中文平台）能多拿专辑名和真实艺人 id。
          var ids = items.filter(function (x) { return !x.album || !x.artists.length || !x.artists[0].id; })
            .map(function (x) { return x.id; }).slice(0, 25);
          if (ids.length) {
            try {
              var fill = await api('/v1/catalog/' + sf + '/songs', {
                quiet: true,
                query: { ids: ids.join(','), include: 'artists' },
              });
              var byId = {};
              // 3.0.0：补回来的艺人关系同时写进艺人记忆。以前这一步只用于本次结果，
              // 紧接着 hydrateArtistIds 又为同一批 id 再发一次一模一样的 ids 请求——搜索白多一跳。
              if (!artMemoAt || Date.now() - artMemoAt > ARMEMO_TTL_MS) { artMemo = {}; artMemoAt = Date.now(); }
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
                      query: { ids: wantIds.join(','), include: 'artists', extend: 'audioTraits' },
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
                    coda.log.warn('AM songs batch failed:', e && e.code, e && e.message);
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
        // 3.5.0 起：内置源搜词/取流链路本来就长，默认时限不够，放到 30 秒
        timeoutMs: 30000,
        async getAudioSource(item, quality) {
          var hit = await relayResolve(item, quality);
          if (hit) return hit;
          var note = relayMissNote();
          // 3.4.6：候选 0 且全是「同名别人的版本」时，别再说得像是苹果那边锁了——
          // 这句会原样出现在宿主的失败提示里，说清楚才能让人知道该开「模糊」还是换源。
          var why = relayExactMiss
            ? ('内置源里只搜到 ' + relayExactMiss + ' 条同名录音，署名或时长对不上原唱（多半是别人的版本）')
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
          // 1.3.8：这首的音是从别的平台接来的（可能还是翻唱），词就必须跟那条录音走。
          // 先拿跨源词，AM 的 catalog 词只在跨源没词时兜底 —— 否则会出现
          // 「放的是翻唱、词是原唱」这种对不上的情况。
          var pickedNow = id ? relayPicked[id] : null;
          if (pickedNow) {
            try {
              var fromPick = await relayLyric(item);
              if (fromPick) {
                try { coda.log.warn('歌词：' + String(item && item.title || '') + ' 用接力源的词（' + relayProviderName(pickedNow.provider) + relayCoverLabel(pickedNow) + '）'); } catch (e1) { }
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
          var catForLyr = '';
          try {
            catForLyr = catalogIdOf(item) || (/^i\./.test(id) ? await libraryCatalogId(id) : id);
          } catch (eCat) { catForLyr = ''; }
          if (!skipAmLyr && catForLyr && /^\d+$/.test(String(catForLyr))) {
            var amllHit = null;
            try { amllHit = await amllTtml('am-lyrics', catForLyr, 2400); } catch (eAmll) { amllHit = null; }
            if (amllHit) {
              try { coda.log.warn('歌词：' + String(item && item.title || '') + ' 用逐字词库（am-lyrics ' + catForLyr + (amllHit.yrc ? ' · 逐字' : ' · 行级') + '）'); } catch (eAL) { }
              return amllHit;
            }
          }
          // 3.3.1：本平台自己播的歌，也要先问免登录的逐字源（网易 yrc、词库的网易/QQ 号），
          // 不能因为 Apple 登录了、给得出「行级」词就当场定案 —— 那样永远拿不到逐字。
          // 行级词先记着：Apple 那边要是有逐字（TTML 带词级时间）就换 Apple 的。
          var lineBest = null;
          if (!skipAmLyr) {
            var freeLrc = null;
            try { freeLrc = await relayLyric(item); } catch (eFree) { freeLrc = null; }
            if (freeLrc && freeLrc.yrc) {
              try { coda.log.warn('歌词：' + String(item && item.title || '') + ' 用免费逐字词'); } catch (eFL) { }
              return freeLrc;
            }
            if (freeLrc) lineBest = freeLrc;
          }
          if (!skipAmLyr) {
            var amLrc = null;
            try { amLrc = await amCatalogLyric(item, id); } catch (eAm) { amLrc = null; }
            if (amLrc && amLrc.yrc) return amLrc;
            if (amLrc && !lineBest) lineBest = amLrc;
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
            if (chartTopCache.key === ckey && Date.now() - chartTopCache.at < 10 * 60 * 1000) return chartTopCache.rows;
            if (!chartTopCache.key) {
              var savedTop = JSON.parse(coda.storage.get(ckey, 'null'));
              if (savedTop && savedTop.rows && savedTop.rows.length && Date.now() - (savedTop.at || 0) < 6 * 60 * 60 * 1000) {
                chartTopCache = { key: ckey, at: savedTop.at || 0, rows: savedTop.rows };
                chartTopRefresh(sf);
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
            coda.log.warn('AM charts failed:', e && e.code, e && e.message);
          }
          if (out.length) {
            chartTopCache = { key: ckey, at: Date.now(), rows: out };
            try { coda.storage.set(ckey, JSON.stringify({ at: Date.now(), rows: out })); } catch (eS) { }
          }
          return out;
        },

        async getToplistPreview(chart) {
          var id = keyOf(chart);
          if (!id) return [];
          var cached = previewCache[id];
          if (cached && Date.now() - cached.at < PREVIEW_TTL_MS) return cached.rows;
          var sf = await storefront();
          try {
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
                query: { types: kind, limit: '50' },
              });
              var group = ((json.results || {})[kind] || [])[0];
              var rows = (group && group.data) || [];
              return cachePreview(id, rows.slice(0, 50).map(function (x) { return { song: song(x) }; }));
            }
            var detail = await api('/v1/catalog/' + sf + '/playlists/' + id, {
              query: { include: 'tracks' },
            });
            var rel = detail.data && detail.data[0] && detail.data[0].relationships;
            var tracks = (rel && rel.tracks && rel.tracks.data) || [];
            return cachePreview(id, tracks.slice(0, 10).map(function (x) { return { song: song(x) }; }));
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
          try { coda.log.warn('AM 资料库：歌单列表 ' + out.length + ' 个，用时 ' + (Date.now() - tList) + 'ms'); } catch (e9) { }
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
                coda.log.warn(bits.join(' · '));
                likedSave(likedList);
                return likedList;
              }
            }
          } catch (e) {
            coda.log.warn('AM 喜欢列表：读「喜爱歌曲」失败 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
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
            coda.log.warn('AM 喜欢列表：读不到「喜爱歌曲」，按资料库评分筛出 ' + onlyRated.length + '/' + fallback.length + ' 首');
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
            coda.log.warn('AM home browse failed:', e && e.code, e && e.message);
            return [];
          });
          // 1.0.1：换区时账号推荐（永远按账号地区）会让整页看起来还是原区，直接跳过
          var recP = (hasSession() && !REGION_OVERRIDE) ? recommendationItems().catch(function (e) {
            coda.log.warn('AM home rec failed:', e && e.code, e && e.message);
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
            try { coda.log.warn('AM 推荐页：推荐歌单 ' + merged.length + ' 个（关狂暴，最多 ' + HOME_SLIM_PLAYLISTS + ' 个）'); } catch (eHs) { }
          }
          var feed = { playlists: merged };
          // 原版「现在就听」下面是横向的歌曲/新专辑货架，这里一起给宿主
          var songsOut = got[2] || [];
          if (songsOut.length) feed.songs = songsOut;
          return feed;
        },

        /** 首页歌曲位：推荐歌曲 + 编辑货架歌曲，去重后按原顺序取前 N 首 */
        async getHomeSongs(limit) {
          return await homeSongs(numOr(limit, 12));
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
            var partsC = id.split(':');
            var sfC = REGION_CODES[partsC[1]] ? partsC[1] : await storefront();
            var kindC = partsC[2] || 'songs';
            // 2.4.28：歌曲榜是插件自己造的伪 id，以前没有兜底——限流或断网时点开就是
            // 宿主那句「加载失败」。现在把拼好的榜单落盘 6 小时，取数失败就先出落盘那份。
            var ckC = 'am-chartrows:' + SESSION_SLOT + ':' + id;
            var savedC = null;
            try { savedC = JSON.parse(coda.storage.get(ckC, 'null')); } catch (eS0) { savedC = null; }
            var rowsC = null, grpNameC = '';
            try {
              var jC = await api('/v1/catalog/' + sfC + '/charts', { query: { types: kindC, limit: '100' } });
              var grpC = (((jC || {}).results || {})[kindC] || [])[0] || {};
              rowsC = grpC.data || [];
              grpNameC = grpC.name || '';
              if (rowsC.length) { try { coda.storage.set(ckC, JSON.stringify({ at: Date.now(), name: grpNameC, rows: rowsC })); } catch (eS1) { } }
            } catch (eC2) {
              if (savedC && savedC.rows && savedC.rows.length && Date.now() - (savedC.at || 0) < 6 * 3600 * 1000) {
                rowsC = savedC.rows;
                grpNameC = savedC.name || '';
                try { coda.log.warn('AM 榜单：' + id + ' 取数失败，先用 ' + Math.round((Date.now() - (savedC.at || 0)) / 60000) + ' 分钟前那份'); } catch (eC3) { }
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
            var songsC = rowsC.slice(0, 100).map(song);
            try { await Promise.all([markLiked(songsC, null), hydrateArtistIds(songsC)]); } catch (eC) { }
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
              var json = await catalogFetch('playlists', id, { include: 'tracks' });
              itemCat = dataList(json)[0] || pl;
              // 用 catalogFetch 实际命中的店面拼补页地址，跨区歌单不会因为店面不同 404
              var sfvCat = lastCatalogStorefront || await pSfCat || await storefront();
              tracksCat = await playlistTracks(itemCat, '/v1/catalog/' + sfvCat + '/playlists/' + id);
              // 2.4.26：落到外区那条时，曲目名按 isrc 锁成国区写法，
              // 放歌时跨源匹配才认得出「同一个录音」。
              if (detailLockOn() && lastCatalogStorefront !== CN_SF) {
                try { await libTracksLock(tracksCat); catLocked = true; } catch (eLk4) { }
              }
              plDetailSet('pl:' + id, itemCat, tracksCat);
            }
            var plOut = playlist(itemCat);
            // 1.5.9：一行时耗，方便核对「外区歌单点开」到底慢在取数还是慢在渲染
            try {
              coda.log.warn('AM 歌单详情：' + id + ' ' + tracksCat.length + ' 首 · ' + (Date.now() - tDetCat) + 'ms' +
                (cachedCat ? (catFromDisk ? '（落盘）' : '（内存）') : '（网络）'));
            } catch (eDT) { }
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
            try {
              await Promise.all([
                catLocked ? null : libTracksLock(tracksCat),
                libTitleLock(plOut, itemCat),
              ]);
            } catch (eLk) { }
            var songsCat = tracksCat.map(song);
            var favCat = null;
            try { favCat = favNow || await raceMs(favoriteIds(), 300, null); } catch (e) { favCat = null; }
            await Promise.all([markLiked(songsCat, favCat), hydrateArtistIds(songsCat)]);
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
              coda.log.warn('AM 歌单详情：' + id + ' 曲目取不到 ' + (e && e.message));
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
                  coda.log.warn('AM 歌单详情：' + id + ' 改用目录 ' + catFb + ' 取到 ' + tracks.length + ' 首（' + (lastCatalogStorefront || '') + '）');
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
          try { out.isLiked = await pLiked; } catch (e3) { }
          return { album: out, songs: songsOut };
        },

        async getArtistDetail(ar) {
          var id = keyOf(ar);
          var arName = String((ar && (ar.name || (ar.data && (ar.data.name || ar.data.artistName)))) || '').trim();
          // 1.6.1：r.xxx 这类资料库 id 在目录里查不到，先按名字换回目录 id，
          // 别拿它把七个区服挨个试一遍 404（真机感受就是点了要愣两秒）。
          if (id && !catalogArtistId(id)) id = '';
          // 1.6.1：宿主偶尔只传来名字（列表里 id 没补上），以前直接「缺少艺人 id」判失败，
          // 表现就是点歌手名没反应。这里先按名字把 id 找回来。
          if (!id && arName) {
            try { id = await resolveArtistIdByName(arName); } catch (eN) { id = ''; }
          }
          if (!id) {
            try { coda.log.warn('AM 艺人页：没有可用的艺人 id（名字：' + (arName || '空') + '）'); } catch (eL3) { }
            throw coda.sources.error('unsupported', '缺少艺人 id');
          }
          var json;
          try {
            // 艺人资源默认只带 albums 关系，songs 要显式 include，否则艺人页一首歌都没有
            json = await catalogFetch('artists', id, { include: 'songs,albums' });
          } catch (e) {
            coda.log.warn('AM 艺人页：' + id + ' 取详情失败 ' + (e && e.message));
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
            coda.log.warn('AM 艺人页：' + id + (arName ? '（' + arName + '）' : '') + ' 在当前地区与美区都不可用');
            throw coda.sources.error('unsupported', '这个艺人在当前地区不可用');
          }
          try { coda.log.warn('AM 艺人页：' + id + ' ' + ((item.attributes && item.attributes.name) || arName) + ' 打开正常'); } catch (eL) { }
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
          var out = artist(item);
          // 1.5.6：艺人关注已整体移除，艺人页不再报关注态
          var albumsRel = item.relationships && item.relationships.albums && item.relationships.albums.data || [];
          if (albumsRel.length) {
            out.albumCount = albumsRel.length;
            out.data = out.data || {};
            out.data.albumCount = albumsRel.length;
          }
          // 热门歌曲：详情里的 songs 关系就是热度序，原版也是这么排的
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
            return { items: await hydrateArtistIds(rows.map(song)), hasMore: rows.length >= limit };
          } catch (e) {
            return { items: [], hasMore: false };
          }
        },

        async getArtistAlbums(ar, limit, offset) {
          var id = catalogArtistId(keyOf(ar));
          if (!id) {
            var nmA = String((ar && ((ar.attributes && ar.attributes.name) || ar.name || (ar.data && ar.data.name))) || '');
            if (nmA) { try { id = await resolveArtistIdByName(nmA); } catch (eA3) { id = ''; } }
          }
          if (!id) return { items: [], hasMore: false };
          limit = numOr(limit, 50);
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
              coda.log.warn('AM 收藏：' + lc + ' 账号区（' + acctSfNow + '）没有这只录音，只保存在本机');
            } else {
              pendingForget(id, cat); pendingLocalClear(lc);
              try { localSongSet(s, false); } catch (eLS2) { }
              coda.log.warn('AM 收藏：已取消本机收藏 ' + lc);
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
                coda.log.warn('AM 收藏：评分写入失败 ' + wcat + ' ' + (e && e.message) +
                  ((e && e.body) ? ' ' + e.body : '') + '，改走 favorites');
                if (ratingsVerdict(e) === 'closed') ratingsClose();
              }
            }
            if (!done) {
              try { await favoritesWrite(wcat, likedNow, winfo); done = true; }
              catch (e) {
                firstErr = e;
                coda.log.warn('AM 收藏：favorites 写入失败 ' + wcat + ' ' + (e && e.message) + ' ' + ((e && e.body) || ''));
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
                  coda.log.warn('AM 收藏：favorites 没同步上 ' + wcat + ' ' + ((e && e.message) || ''));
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
                coda.log.warn('AM 收藏：目录 id 跨区换算 ' + (wcat || '-') + ' → ' + altCat + '（当前区服）已写入');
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
              coda.log.warn('AM 收藏：rating ' + (liked ? 'like ' : 'unlike ') + cands[r] + ' · ' + verdict);
              afterLikeWrite(!!liked, cands[r], sIsrc, sFp);
              return;
            } catch (e) {
              ratingErr = e;
              coda.log.warn('AM 收藏：rating 失败 ' + cands[r] + ' ' + (e && String(e.message)));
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
              coda.log.warn('AM 诊断 storefront=' + sf.status + ' library=' + lb.status + ' ' + lbt);
            } catch (e2) { coda.log.warn('AM 诊断失败 ' + (e2 && e2.message)); }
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
          try { coda.log.warn('AM 歌单收藏：点击 ' + id + ' → ' + (subscribed ? '收藏' : '取消')); } catch (e) { }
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
                coda.log.warn('AM 歌单收藏：' + id + '「' + title + '」没有目录 id，按已在资料库处理');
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
                coda.log.warn('AM 歌单收藏：' + cat + ' 已在资料库 ' + had[0] + ' · 补打 favorites 对齐原版');
              } catch (e) {
                coda.log.warn('AM 歌单收藏：' + cat + ' 已在资料库 ' + had[0] + ' · 跳过写入');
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
              coda.log.warn('AM 歌单收藏：' + cat + ' 已提交，等 Apple 刷新列表');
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
                coda.log.warn('AM 歌单收藏：favorites 没写进去 ' + cat + ' ' + (e && e.message) + ((e && e.body) ? ' ' + e.body : ''));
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
              coda.log.warn('AM 歌单收藏：已收藏 ' + cat + '「' + title + '」· favorites 已同步');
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
                  coda.log.warn('AM 歌单收藏：' + cat + ' Apple 回「已存在」，按已收藏处理');
                  return;
                }
                addErr = e;
                coda.log.warn('AM 歌单收藏：写入被拒 ' + (e && e.message) + ' ' + ((e && e.body) || ''));
              }
            }
            if (addErr) {
              // 1.6.6：失败要给出能看懂的原因，别让用户反复点（每点一次都可能多一个副本）
              var why = String((addErr && (addErr.body || addErr.message)) || '');
              var msg = '歌单没能加入资料库（Apple 拒绝写入）';
              if (/40015|cloudlibrary|not.*subscrib|subscri/i.test(why)) msg = '当前账号没有资料库权限（未订阅），收藏不了';
              else if (/404|not.?found/i.test(why)) msg = '这个歌单在你账号所在地区不可用，收藏不了';
              else if (/403|forbidden/i.test(why)) msg = 'Apple 拒绝了这次收藏，请稍后再试';
              coda.log.warn('AM 歌单收藏：' + cat + '「' + title + '」写入失败 ' + why);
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
                coda.log.warn('AM 歌单收藏：已加入资料库 ' + cat + ' → ' + got[0] + ' · 服务器已确认');
                return;
              }
              if (att < 2) await sleepMs(700);
            }
            // 三秒内列表还没刷新是常态，不能报错让人再点一次（再点就是副本）
            countDirty = true;
            plDetailForget('pl:' + cat);
            coda.log.warn('AM 歌单收藏：已提交 ' + cat + '「' + title + '」· 列表刷新后自动显示');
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
                    coda.log.warn('AM 歌单收藏：已加入资料库 ' + cat + ' → ' + found[0] + ' · 后台复核通过');
                    return;
                  }
                } catch (e) { /* 网络抖一下就下一轮 */ }
              }
              plLikedForget(cat);
              plPendingForget(cat);
              countDirty = true;
              coda.log.warn('AM 歌单收藏：Apple 最终没收录 ' + cat + '「' + title + '」· 标记已撤，可重试');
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
            coda.log.warn('AM 歌单收藏：' + id + '「' + title + '」是系统收藏歌单，不能取消收藏');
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
                coda.log.warn('AM 歌单收藏：favorites 取消没成 ' + cat + ' ' + (e && e.message));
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
              coda.log.warn('AM 歌单收藏：已取消 ' + cat + ' · favorites 已撤，资料库无副本，本地镜像已清');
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
              coda.log.warn('AM 歌单收藏：' + cat + ' 已取消（列表未刷新，稍后核对）');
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
                    coda.log.warn('AM 歌单收藏：' + cat + ' 后台补删 ' + found.join(','));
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
              coda.log.warn('AM 歌单收藏：移出 ' + ids[k] + ' 失败 ' + (e && e.message));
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
            coda.log.warn('AM 歌单收藏：已移出资料库 ' + ids.join(',') + ' · 服务器已接受，本地镜像已清');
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
          coda.log.warn('AM 歌单收藏：已移出资料库 ' + ids.join(',') + ' · 服务器已确认');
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
                coda.log.warn('AM 专辑收藏：' + cat + ' 已在资料库 ' + pre.byCat[cat] + ' · 跳过写入');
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
              coda.log.warn('AM 专辑收藏：已加入资料库 ' + cat);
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
          coda.log.warn('AM 专辑收藏：已移出资料库 ' + libId + (left ? '（列表过期，稍后再看）' : ' · 服务器已确认'));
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
          coda.log.warn('AM 歌单：已改名为「' + nm + '」');
          return playlist({ id: pid, attributes: { name: nm } });
        },

        async deletePlaylist(pl) {
          var pid = keyOf(pl);
          if (!pid) throw coda.sources.error('unsupported', '缺少歌单 id');
          if (pid.indexOf('p.') !== 0) throw coda.sources.error('unsupported', '只能删除自己资料库里的歌单');
          await api('/v1/me/library/playlists/' + pid, { method: 'DELETE' });
          invalidatePlaylistCaches();
          coda.log.warn('AM 歌单：已删除 ' + pid);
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
    coda.log.warn('Apple Music 插件 v' + PLUGIN_VERSION + ' 已加载（' + (FORCE_STOREFRONT ? regionLabel(FORCE_STOREFRONT) : (REGION_OVERRIDE ? '内容区 ' + regionLabel(REGION_OVERRIDE) : '跟随账号地区')) + '）');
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
          coda.log.warn('AM 探索：分行 ' + rows.length + ' 个（' + rows.slice(0, 5).map(function (r) { return r.title; }).join(' / ') + '）');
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
        coda.log.warn('AM 收藏对账：云端 ' + cloud + ' 首 · 本机 ' + localN + ' 首 · 上行 ' + up +
          (failed ? '（失败 ' + failed + '）' : '') + ' · 下行 ' + down + ' · 本区（' + (sfCur || '未定') +
          '）认回 ' + mapped + ' 首' + (deferred ? ' · 补写 ' + deferred + ' 首' : '') +
          ' · 共用 ' + ms + 'ms');
      } catch (e5) { }
      return { cloud: cloud, local: localN, up: up, down: down, failed: failed, mapped: mapped, deferred: deferred, sf: sfCur, ms: ms };
    } catch (e) {
      try { coda.log.warn('AM 收藏对账：失败 ' + ((e && e.message) || '')); } catch (e6) { }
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
          coda.log.warn('AM 本地迁移：歌曲批（' + chunk.length + ' 首）没写进去 ' + ((e && e.message) || ''));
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
      coda.log.warn('AM 本地迁移：已推送 ' + songs + ' 首歌曲 / ' + pls + ' 个歌单到 Apple');
      localToast('本地收藏已同步到 Apple Music');
    } catch (e) {
      coda.log.warn('AM 本地迁移：失败 ' + ((e && e.message) || ''));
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
        try { coda.log.warn('AM 本地镜像：喜欢列表可能不全（' + remote.length + ' 首），这轮不剪枝'); } catch (e) { }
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
      if (goneS) { try { coda.log.warn('AM 本地镜像：清掉 ' + goneS + ' 首 Apple 侧已取消的喜欢'); } catch (e) { } }
      coda.log.warn('AM 本地镜像：喜欢 ' + n + ' 首已同步到本地（过期后照旧显示）');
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
          if (killed) { gone += killed; try { coda.log.warn('AM 资料库：探针确认 ' + killed + ' 个歌单 Apple 侧已不存在，清掉残留卡片'); } catch (eR) { } }
        } catch (eQ) { }
      }
      if (gone) { try { coda.log.warn('AM 资料库：清掉 ' + gone + ' 个 Apple 侧已不存在的本地镜像歌单'); } catch (e) { } }
      if (heldBack) { try { coda.log.warn('AM 资料库：本轮列表比本地短（' + remote.length + ' < ' + pidLocalN + '），' + heldBack + ' 个歌单待下轮再验'); } catch (e) { } }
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
      try { coda.log.warn('AM 收藏：本地记账 ' + (on ? 'like ' : 'unlike ') + localSongKeyOf(s) + '（非会员）'); } catch (e) { }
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
          coda.log.warn('AM 收藏：会员态清掉本地记录 ' + localSongKeyOf(s));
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
      try { coda.log.warn('AM 收藏：Apple 拒绝写入，已记到本地 ' + (on ? 'like ' : 'unlike ') + localSongKeyOf(s)); } catch (e2) { }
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
      try { coda.log.warn('AM 歌单收藏：本地记账 ' + localPlKeyOf(pl) + ' → ' + (on ? '收藏' : '取消')); } catch (e) { }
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
          coda.log.warn('AM 歌单收藏：会员态清掉本地记录 ' + localPlKeyOf(pl));
          return;
        }
        if (on && !localFallbackAllowed(e)) throw e;
      }
      if (!localFallbackAllowed(e)) throw e;
      if (!localPlSet(pl, on)) throw e;
      localToast(on ? ('已收藏到「' + localPlTitle(pl && pl.title) + '」') : '已取消收藏（本地）');
      try { coda.log.warn('AM 歌单收藏：Apple 拒绝写入，已记到本地 ' + localPlKeyOf(pl)); } catch (e2) { }
      if (on) {
        try {
          var pr2 = localPlEnrich(localPlKeyOf(pl));
          if (pr2 && pr2.then) await Promise.race([pr2.catch(function () { }), sleepMs(3000)]);
        } catch (e3) { }
      }
    }
  };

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
      coda.log.warn('AM 喜欢列表：本地收藏补 ' + added + ' 首（共 ' + out.length + '）· 本机收藏 ' +
        pendingLocalCount() + '(补偿表)/' + localOnlyStored() + '(本地库)' +
        (loNames.length ? '· 本机曲目 ' + loNames.join('／') : '') +
        (err ? '· Apple 侧读取失败已忽略' : ''));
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
          try { coda.log.warn('AM 本地歌单：已补上曲目数 ' + c + ' → ' + n); } catch (e3) { }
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
      try { coda.log.warn('AM 资料库：合并 ' + merged + ' 个同内容歌单（不同区服语言名）'); } catch (e) { }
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
      coda.log.warn('Apple Music 插件，让音乐无国界。切区只换「能看到哪些内容」，资料库、收藏、推荐仍属于你自己的账号，不用那个区的 Apple ID、订阅或代理。');
      coda.log.warn('换区（常用）：' + REGION_HINT_COMMON);
      coda.log.warn('换区（其他）：' + REGION_HINT_MORE);
      coda.log.warn('换区（其他）：' + REGION_HINT_MORE2);
      coda.log.warn('换区（语法）：只写区名就切（「国区」「港区」「/jp」）；「跟随」回账号地区；区名后面带歌名（「港区 陈奕迅」）按普通搜索走，不切区。当前内容区：' + (cur || '跟随账号'));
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
      try { coda.log.warn('教程 ' + nSel + '｜' + itSel[0] + '：' + itSel[1]); } catch (eS) { }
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
    try { coda.log.warn(stateLine); } catch (e0) { }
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
    try { coda.log.warn('模糊：已停用（跨源匹配已内置）'); } catch (e) { }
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
      coda.log.warn('探索：狂暴模式 ' + (on ? '已打开（每个分类各占一行、不限行数、每行不截条数）' : '已关闭（整页约 50 个歌单）'));
    } catch (e) { }
    try { coda.ui.toast(on ? '狂暴模式：开（探索页分类全量铺开）' : '狂暴模式：关（整页约 50 个歌单）'); } catch (e2) { }
    // 规则变了，把货架清单重排一次并让宿主重取，回到探索页就是新结构
    Promise.resolve().then(function () { return EXPLORE_CAPS.getShelves(); }).then(function (rows) {
      exploreShelfSync(rows);
      exploreCacheSave(rows);
      if (pluginHandle && pluginHandle.changed) { try { pluginHandle.changed(); } catch (e3) { } }
      try { coda.log.warn('探索：已按' + (on ? '狂暴' : '适度') + '重排 ' + rows.length + ' 行'); } catch (e4) { }
    }).catch(function () { });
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
      try { coda.log.warn('[匹配自检] 用法：测匹配 歌名|艺人|时长秒，例如「测匹配 晴天|周杰伦|269」'); } catch (e0) { }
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
      try { coda.log.warn('[匹配自检] 歌名解析不出键：' + title); } catch (e3) { }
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
      coda.log.warn('[匹配自检] 要找「' + want.title + '」· 艺人 ' + ((want.artists || []).join('+') || '无') +
        ' · ' + (want.ms > 0 ? Math.round(want.ms / 1000) + 's' : '无时长'));
      coda.log.warn('[匹配自检] 搜 ' + queries.length + ' 句（' + queries.join(' / ') + '）· 池 ' + pool.length +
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
      coda.log.warn('[匹配自检] 同名 exact ' + exact + ' 条 · 艺人命中 ' + artistOk + ' 条 · 过门 ' + passed + ' 条');
    } catch (e9) { }
    // 3.8.4：不给艺人时「同名」根本不算证据——《长城》这种名字不同歌手各有一首，
    // 判定会挑到别人的《长城》还报「能放」。这里必须把话说明白。
    if (!artist && exact > 1) {
      try {
        coda.log.warn('[匹配自检] ⚠ 没给艺人：同名 ' + exact + ' 条里可能有别的歌（同名不同曲），' +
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
        coda.log.warn('[匹配自检] ' + (s.score >= 0 ? '✓' : '×') + ' ' + why + ' · ' +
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
          coda.log.warn('[匹配自检] 结论：架子上没有同一条录音 —— 最近的一条是 ' +
            relayProviderName(near.cand.provider) + '《' + near.cand.title + '》' +
            ((near.cand.artists || []).join('+') || '无署名') + ' · ' +
            (near.cand.ms > 0 ? Math.round(near.cand.ms / 1000) + 's' : '无时长') +
            (near.diff >= 0 ? ('（差 ' + Math.round(near.diff / 1000) + 's）') : '') +
            '，署名和时长都跟这首对不上，判成另一首歌');
        } catch (e11a) { }
      } else {
        try { coda.log.warn('[匹配自检] 结论：架子上没有同一条录音，连同名候选都没有（不是通道的事，换源也拿不到）'); } catch (e11) { }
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
        coda.log.warn('[匹配自检] 结论：' + (sure ? '能放 —— ' : '这条能出声，但没法确认是这首 —— ') +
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
        coda.log.warn('[匹配自检] 结论：认出来了但没拿到地址 —— ' + relayProviderName(best.cand.provider) +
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
      coda.log.warn('缓存（只读统计，不动数据）：共 ' + st.keys + ' 个键 · 已用 ' + sizeLabel(st.total) + '（' + st.total + ' B）· 枚举方式 ' + localKeySrc);
      for (var j = 0; j < st.rows.length; j++) coda.log.warn('缓存：' + st.rows[j].log);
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
      try { coda.log.warn('AM 资料库：手动同步完成 ' + msg); } catch (e) { }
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
      try { coda.log.warn('AM 资料库：Apple 侧读取失败，改用本地收藏 ' + ((e && e.message) || '')); } catch (e2) { }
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
          if (addedUp) coda.log.warn('AM 资料库：直连 Apple 补上宿主漏报的 ' + addedUp + ' 个歌单（Apple 侧 ' + extra.length + ' 个）');
        }
        // 诊断行：三个数一对，谁少了一眼看得出来（60 秒最多一条）
        if (Date.now() - libDiagAt > 60000) {
          libDiagAt = Date.now();
          var mirN = 0;
          for (var kn in dMir.pl) { if (dMir.pl[kn]) mirN++; }
          coda.log.warn('AM 资料库：账号 ' + acctId() + ' · Apple 侧 ' + remote.length + ' 个 · 本地镜像 ' + mirN + ' 个');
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
    if (added || favRow) {
      try { coda.log.warn('AM 资料库：本地收藏补 ' + added + ' 个歌单（共 ' + out.length + '）'); } catch (e) { }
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
        try { coda.log.warn('AM 本地歌单：目录取不到，用本地记录 ' + cat + ' ' + ((e && e.message) || '')); } catch (e2) { }
        // 1.8.6：会员期这条本地歌单在 Apple 目录里已经 404（原版删了 / 下架），说明收藏源已不存在，
        // 本地镜像跟着清掉，别在音乐库里留一张 0 首的空卡片。
        if (localKnownMember() === true && /404/.test(String((e && e.message) || ''))) {
          // 只认「它自己区服也 404」。没学到来源区服时不再一律保留（那就是 0 首死卡的来源），
          // 而是轮换区服问一遍真身：认出来就记下来源区服，全 404 才进「连中两次」的清理。
          if (!catSfGet(cat)) {
            var pu = { sf: '', gone: false };
            try { pu = await plTruthProbe(cat, '', 2200); } catch (ep) { pu = { sf: '', gone: false }; }
            if (pu && pu.sf) {
              try { coda.log.warn('AM 本地歌单：' + cat + ' 在 ' + pu.sf + ' 区还在，记下来源区服'); } catch (e4a) { }
            } else if (!pu || !pu.gone) {
              try { coda.log.warn('AM 本地歌单：' + cat + ' 404 且区服不明，先保留卡片'); } catch (e4) { }
            } else {
              var strikeU = pl404Strike(cat);
              if (strikeU < 2) {
                try { coda.log.warn('AM 本地歌单：' + cat + ' 各区都 404（第 ' + strikeU + ' 次），先留着卡片'); } catch (e4b) { }
              } else {
                try {
                  plMarkGone(id);
                  plMarkGone(cat);
                  var pmU = plMapAll(), pkU;
                  for (pkU in pmU) { if (String(pmU[pkU]) === cat) { plMarkGone(pkU); break; } }
                  localPlDropMirror(cat);
                  coda.log.warn('AM 本地歌单：' + cat + ' 各区连续 404，清掉本地收藏');
                } catch (e4c) { }
              }
            }
          } else {
            var strikeN = pl404Strike(cat);
            if (strikeN < 2) {
              try { coda.log.warn('AM 本地歌单：' + cat + ' 在 ' + catSfGet(cat) + ' 区 404（第 1 次），先留着卡片'); } catch (e5) { }
            } else {
              try {
                plMarkGone(id);
                plMarkGone(cat);
                var pmAll = plMapAll(), pk;
                for (pk in pmAll) { if (String(pmAll[pk]) === cat) { plMarkGone(pk); break; } }
                localPlDropMirror(cat);
                coda.log.warn('AM 本地歌单：' + cat + ' 在 ' + catSfGet(cat) + ' 区连续 404，清掉本地收藏');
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
          try { coda.log.warn('AM 资料库：' + id + ' 404（第 1 次），先留着镜像'); } catch (e6) { }
        } else {
          try {
            plMarkGone(id);
            localPlDropMirror(id);
            coda.log.warn('AM 资料库：' + id + ' 在 Apple 侧已删除，清掉本地镜像');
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
            coda.log.warn('AM 收藏：喜爱歌曲歌单页补上 ' + mergedL.added + ' 首本机收藏（服务端没有这几条' +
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

  // 启动后先把店面缓存焐上：搜索和首页取数都要先知道店面 id，不预热的话
  // 每次冷启动第一次搜索都要白等 0.4~0.8 秒。失败了无所谓，真正用到时
  // storefront() 自己会再取一次。
  if (typeof setTimeout === 'function' && hasSession()) {
    setTimeout(function () {
      try { storefront().catch(function () { return ''; }); } catch (e) { /* 预热失败无所谓 */ }
    }, 300);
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
