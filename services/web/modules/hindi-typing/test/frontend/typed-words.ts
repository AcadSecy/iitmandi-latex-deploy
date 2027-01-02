/**
 * Words as people type them, and the spelling that has to come first. Only
 * here for the tests: most of them are common words, those of the second list
 * are not in the module's own list, so the rules have to find them.
 */
export const COMMON_WORDS = `
namaste नमस्ते|namaskar नमस्कार|dhanyavaad धन्यवाद|dhanyawad धन्यवाद|kripya कृपया|swagat स्वागत|hindi हिंदी|bharat भारत|bhaarat भारत
desh देश|duniya दुनिया|pani पानी|paani पानी|khana खाना|pita पिता|mata माता|bhai भाई|bahan बहन|behan बहन|beta बेटा|beti बेटी
parichay परिचय|vidyarthi विद्यार्थी|vidyaarthi विद्यार्थी|chhatra छात्र|chhaatra छात्र|shikshak शिक्षक|shiksha शिक्षा|adhyapak अध्यापक
acharya आचार्य|guru गुरु|shishya शिष्य|vidyalaya विद्यालय|mahavidyalaya महाविद्यालय|vishwavidyalaya विश्वविद्यालय
vishvavidyalay विश्वविद्यालय|sansthan संस्थान|vibhag विभाग|kaksha कक्षा|paath पाठ|pustak पुस्तक|pustakalaya पुस्तकालय|kitab किताब
kitaab किताब|kitabon किताबों|pariksha परीक्षा|pareeksha परीक्षा|parinam परिणाम|prashn प्रश्न|prashna प्रश्न|uttar उत्तर|sawal सवाल
jawab जवाब|ank अंक|shodh शोध|anusandhan अनुसंधान|prayog प्रयोग|prayogshala प्रयोगशाला|upkaran उपकरण|yantra यंत्र|vidhi विधि
prakriya प्रक्रिया|uddeshya उद्देश्य|siddhant सिद्धांत|niyam नियम|sutra सूत्र|nishkarsh निष्कर्ष|saransh सारांश|sandarbh संदर्भ
bhumika भूमिका|adhyay अध्याय|bhag भाग|vishay विषय|soochi सूची|suchi सूची|talika तालिका|chitra चित्र|aakriti आकृति|matra मात्रा
truti त्रुटि|ausat औसत|vishleshan विश्लेषण|ganana गणना|ganit गणित|vigyan विज्ञान|vigyaan विज्ञान|vaigyanik वैज्ञानिक|bhautiki भौतिकी
rasayan रसायन|rasayanik रासायनिक|jeev जीव|jaivik जैविक|praudyogiki प्रौद्योगिकी|taknik तकनीक|takneek तकनीक|takniki तकनीकी
vidyut विद्युत|suchna सूचना|sanchar संचार|mashin मशीन|urja ऊर्जा|oorja ऊर्जा|shakti शक्ति|bal बल|gati गति|veg वेग|tvaran त्वरण
dravyaman द्रव्यमान|ghanatva घनत्व|dab दाब|taap ताप|taapmaan तापमान|tapman तापमान|ooshma ऊष्मा|prakash प्रकाश
dhwani ध्वनि|tarang तरंग|aavritti आवृत्ति|dhara धारा|pratirodh प्रतिरोध|chumbak चुंबक|kshetra क्षेत्र|kshetraphal क्षेत्रफल
aayatan आयतन|lambai लंबाई|chaudai चौड़ाई|unchai ऊँचाई|doori दूरी|kon कोण|tribhuj त्रिभुज|vritt वृत्त|varg वर्ग|aayat आयत
rekha रेखा|bindu बिंदु|samikaran समीकरण|sankhya संख्या|purnank पूर्णांक|dashamlav दशमलव|pratishat प्रतिशत|anupat अनुपात|guna गुणा
yog योग|yoga योग|antar अंतर|shunya शून्य|anant अनंत|prameya प्रमेय|siddh सिद्ध|paribhasha परिभाषा|udaharan उदाहरण|abhyas अभ्यास
paramanu परमाणु|anu अणु|nabhik नाभिक|tatva तत्व|mishran मिश्रण|aml अम्ल|dhatu धातु|gais गैस|dravya द्रव्य|thos ठोस|jal जल
vayu वायु|agni अग्नि|prithvi पृथ्वी|aakash आकाश|akash आकाश|surya सूर्य|chandrama चंद्रमा|tara तारा|grah ग्रह|antariksh अंतरिक्ष
koshika कोशिका|sharir शरीर|shareer शरीर|rakt रक्त|hriday हृदय|mastishk मस्तिष्क|aankh आँख|naak नाक|haath हाथ|hath हाथ
bimar बीमार|dawa दवा|davaai दवाई|chikitsa चिकित्सा|aspatal अस्पताल|swasthya स्वास्थ्य|swasth स्वस्थ|upchar उपचार
paryavaran पर्यावरण|pradushan प्रदूषण|jalvayu जलवायु|mausam मौसम|varsha वर्षा|barish बारिश|badal बादल|hawa हवा|toofan तूफान
baadh बाढ़|bhukamp भूकंप|pahad पहाड़|pahaad पहाड़|parvat पर्वत|himalaya हिमालय|nadi नदी|samudra समुद्र|jangal जंगल|ped पेड़
paudha पौधा|phool फूल|phal फल|patta पत्ता|ghaas घास|khet खेत|kisan किसान|krishi कृषि|anaj अनाज|gehun गेहूँ|chawal चावल
sabzi सब्जी|aloo आलू|seb सेब|kela केला|doodh दूध|dahi दही|ghee घी|chai चाय|cheeni चीनी|namak नमक|roti रोटी|mithai मिठाई
bhojan भोजन|pyaas प्यास|gaay गाय|bhains भैंस|bakri बकरी|ghoda घोड़ा|hathi हाथी|sher शेर|bagh बाघ|kutta कुत्ता|billi बिल्ली
machhli मछली|pakshi पक्षी|chidiya चिड़िया|tota तोता|mor मोर|rajya राज्य|rajdhani राजधानी|zila जिला|shahar शहर|sadak सड़क
rasta रास्ता|raasta रास्ता|makan मकान|kamra कमरा|darwaza दरवाजा|khidki खिड़की|bazar बाजार|dukan दुकान|keemat कीमत|paisa पैसा
rupaya रुपया|vyapar व्यापार|udyog उद्योग|naukri नौकरी|mantri मंत्री|pradhanmantri प्रधानमंत्री|rashtrapati राष्ट्रपति|sarkar सरकार
chunav चुनाव|rajniti राजनीति|loktantra लोकतंत्र|samvidhan संविधान|sanvidhan संविधान|kanoon कानून|nyay न्याय|yuddh युद्ध|shanti शांति
swatantrata स्वतंत्रता|azadi आज़ादी|adhikar अधिकार|kartavya कर्तव्य|samaj समाज|sanskriti संस्कृति|itihas इतिहास|bhugol भूगोल
rashtra राष्ट्र|rashtriya राष्ट्रीय|videsh विदेश|nagrik नागरिक|janta जनता|dharma धर्म|dharm धर्म|bhagwan भगवान|devta देवता
mandir मंदिर|puja पूजा|pooja पूजा|tyohar त्योहार|diwali दिवाली|holi होली|parivar परिवार|patni पत्नी|bachcha बच्चा|bachche बच्चे
ladka लड़का|ladki लड़की|larka लड़का|ladke लड़के|ladkiyan लड़कियाँ|ladkon लड़कों|aurat औरत|mahila महिला|purush पुरुष|aadmi आदमी
insaan इंसान|manushya मनुष्य|vyakti व्यक्ति|mitra मित्र|dost दोस्त|dada दादा|nani नानी|chacha चाचा|raja राजा|rani रानी
bhasha भाषा|akshar अक्षर|shabd शब्द|shabdon शब्दों|vakya वाक्य|vyakaran व्याकरण|kriya क्रिया|lipi लिपि|devnagari देवनागरी
anuvad अनुवाद|sahitya साहित्य|kavita कविता|kahani कहानी|upanyas उपन्यास|natak नाटक|nibandh निबंध|lekh लेख|patra पत्र|samachar समाचार
sangeet संगीत|geet गीत|nritya नृत्य|kala कला|khel खेल|khiladi खिलाड़ी|jeevan जीवन|janm जन्म|mrityu मृत्यु|prem प्रेम|pyar प्यार
krodh क्रोध|khushi खुशी|dukh दुख|sukh सुख|dard दर्द|chinta चिंता|aasha आशा|vishwas विश्वास|satya सत्य|jhooth झूठ|mehnat मेहनत
sahas साहस|gyan ज्ञान|gyaan ज्ञान|samajh समझ|yaad याद|sapna सपना|vichar विचार|salah सलाह|nirnay निर्णय|yojana योजना
lakshya लक्ष्य|prayas प्रयास|koshish कोशिश|safalta सफलता|samasya समस्या|samadhan समाधान|kathin कठिन|mushkil मुश्किल|aasan आसान
saral सरल|sundar सुंदर|meetha मीठा|garam गरम|thanda ठंडा|safai सफाई|swachh स्वच्छ|shuddh शुद्ध|bhaari भारी|lamba लंबा|gol गोल
tez तेज|majboot मजबूत|kamzor कमजोर|khali खाली|band बंद|mahan महान|vishal विशाल|vishesh विशेष|samanya सामान्य|mahatvapurn महत्वपूर्ण
avashyak आवश्यक|aavashyak आवश्यक|zaroorat जरूरत|upyog उपयोग|sambhav संभव|nishchit निश्चित|spasht स्पष्ट|vibhinn विभिन्न
pratyek प्रत्येक|lagbhag लगभग|turant तुरंत|vartaman वर्तमान|bhavishya भविष्य|prachin प्राचीन|adhunik आधुनिक|varsh वर्ष|mahina महीना
saptah सप्ताह|ghanta घंटा|somvar सोमवार|budhvar बुधवार|shukravar शुक्रवार|ravivar रविवार|bees बीस|hazar हजार|lakh लाख|karod करोड़
aadha आधा|pratham प्रथम|antim अंतिम|shuru शुरू|ant अंत|laal लाल|neela नीला|hara हरा|kaala काला|safed सफेद|sona सोना|loha लोहा
patthar पत्थर|mitti मिट्टी|kagaz कागज|kapda कपड़ा|ghadi घड़ी|kursi कुर्सी|gaadi गाड़ी|yatra यात्रा|vyavahar व्यवहार|anubhav अनुभव
bhavna भावना|mann मन|dil दिल|aatma आत्मा|khush खुश|aashcharya आश्चर्य|khoj खोज|avishkar आविष्कार|nirman निर्माण|vikas विकास
pragati प्रगति|parivartan परिवर्तन|sudhar सुधार|vriddhi वृद्धि|prabhav प्रभाव|sthiti स्थिति|disha दिशा|dakshin दक्षिण|purv पूर्व
pashchim पश्चिम|kendra केंद्र|sthan स्थान|sambandh संबंध|sahayog सहयोग|sahayata सहायता|madad मदद|suraksha सुरक्षा|khatra खतरा
ghatna घटना|karyakram कार्यक्रम|karya कार्य|sammelan सम्मेलन|pradarshan प्रदर्शन|puraskar पुरस्कार|samman सम्मान|vyavastha व्यवस्था
sangathan संगठन|sadasya सदस्य|adhyaksh अध्यक्ष|nirdesh निर्देश|aavedan आवेदन|prakashit प्रकाशित|srot स्रोत|padarth पदार्थ
utpadan उत्पादन|pramukh प्रमुख|prakritik प्राकृतिक|prakriti प्रकृति|tulna तुलना|tathya तथ्य|praman प्रमाण|aadhar आधार
sanrachna संरचना|roop रूप|prakar प्रकार|sarvekshan सर्वेक्षण|aankde आँकड़े|charan चरण|kram क्रम|varnan वर्णन|vyakhya व्याख्या
charcha चर्चा|pranali प्रणाली|niyantran नियंत्रण|pariyojna परियोजना|margdarshan मार्गदर्शन|prerna प्रेरणा|kaushal कौशल|kshamta क्षमता
yogya योग्य|naitik नैतिक|karma कर्म|vachan वचन|drishti दृष्टि|drishya दृश्य|vriksh वृक्ष|amrit अमृत|sanskrit संस्कृत|rishi ऋषि
krishna कृष्ण|ganesh गणेश|ganga गंगा|kripa कृपा|himachal हिमाचल|mandi मंडी|dilli दिल्ली|kshatriya क्षत्रिय|brahman ब्राह्मण|yagya यज्ञ
agya आज्ञा|paksh पक्ष|moksh मोक्ष|prashikshan प्रशिक्षण|nirikshan निरीक्षण|kshama क्षमा|shri श्री|shrimati श्रीमती|shram श्रम
shreshth श्रेष्ठ|shraddha श्रद्धा|aashram आश्रम|ratri रात्रि|stri स्त्री|shastra शास्त्र|vastra वस्त्र|vishwa विश्व|swarg स्वर्ग
svayam स्वयं|swatantra स्वतंत्र|swad स्वाद|vidya विद्या|adbhut अद्भुत|prasiddh प्रसिद्ध|virodh विरोध|ichchha इच्छा|ruchi रुचि
main मैं|mein में|hai है|hain हैं|nahi नहीं|nahin नहीं|kya क्या|kyon क्यों|kaise कैसे|kahan कहाँ|yahan यहाँ|kaun कौन|kuch कुछ
kuchh कुछ|bahut बहुत|mera मेरा|meri मेरी|tum तुम|tumhara तुम्हारा|aap आप|aapka आपका|hamara हमारा|uska उसका|unka उनका|unke उनके
mujhe मुझे|tumhen तुम्हें|unhen उन्हें|unhonne उन्होंने|isliye इसलिए|saath साथ|baad बाद|pehle पहले|pahle पहले|aage आगे|peeche पीछे
upar ऊपर|neeche नीचे|andar अंदर|bahar बाहर|lekin लेकिन|parantu परंतु|agar अगर|yadi यदि|tatha तथा|evam एवं|jaise जैसे|aisa ऐसा
itna इतना|hua हुआ|hui हुई|hona होना|hota होता|raha रहा|rahe रहे|gaya गया|gaye गए|kiya किया|diya दिया|liya लिया|liye लिए
aaya आया|sakta सकता|sakte सकते|chahiye चाहिए|karna करना|karne करने|karta करता|karte करते|karke करके|karenge करेंगे|karunga करूँगा
kaam काम|din दिन|raat रात|samay समय|saal साल|ghar घर|logon लोगों|teen तीन|char चार|achchha अच्छा|accha अच्छा|bada बड़ा|badi बड़ी
chhota छोटा|naya नया|purana पुराना|sahi सही|theek ठीक|abhi अभी|kabhi कभी|sirf सिर्फ|keval केवल|zyada ज़्यादा|thoda थोड़ा|pura पूरा
doosra दूसरा|dusra दूसरा|pehla पहला|aaj आज|kal कल|subah सुबह|shaam शाम|hamesha हमेशा|shayad शायद|jaldi जल्दी|achanak अचानक
jagah जगह|tarah तरह|dwara द्वारा|bina बिना|matlab मतलब|arthat अर्थात|jaana जाना|dena देना|lena लेना|aana आना|aata आता
dekhna देखना|dekho देखो|dekha देखा|sunna सुनना|suno सुनो|bolna बोलना|likhna लिखना|likho लिखो|padhna पढ़ना|padho पढ़ो|samajhna समझना
rakhna रखना|milna मिलना|baitho बैठो|uthna उठना|sochna सोचना|poochna पूछना|banana बनाना|batao बताओ|bataiye बताइए|kijiye कीजिए
dijiye दीजिए|lijiye लीजिए|aaiye आइए|chalo चलो|jao जाओ|jaunga जाऊँगा|jayega जाएगा|hoga होगा|honge होंगे|khelna खेलना|seekhna सीखना
girna गिरना|todna तोड़ना|jodna जोड़ना|chhodna छोड़ना|dhoondhna ढूँढ़ना|padhai पढ़ाई|dikhao दिखाओ|bulana बुलाना|gaana गाना
hum हम|ham हम|humein हमें|hamein हमें|humne हमने|hamne हमने|humare हमारे|hamare हमारे|maine मैंने|mujhko मुझको|tumne तुमने
usne उसने|isne इसने|unhein उन्हें|inhone इन्होंने|aapne आपने|dhyan ध्यान|dhyaan ध्यान|dein दें|len लें|rahul राहुल|jaankari जानकारी
jankari जानकारी|saarani सारणी|sarni सारणी|snatak स्नातक|june जून|jun जून|julai जुलाई|april अप्रैल|janwari जनवरी|agast अगस्त
october अक्टूबर|chhatravas छात्रावास|vibhagadhyaksh विभागाध्यक्ष|prarthana प्रार्थना|praarthana प्रार्थना|pradesh प्रदेश|jila जिला
gaon गाँव|shehar शहर|log लोग|sab सब|sabhi सभी|phir फिर|fir फिर|kyunki क्योंकि|kyonki क्योंकि|isi इसी|usi उसी|wahi वही|yahi यही
jahan जहाँ|tarike तरीके|tarika तरीका|prakaar प्रकार|dwaara द्वारा|dvara द्वारा|antargat अंतर्गत|sambandhit संबंधित|adhaarit आधारित
aadharit आधारित|aadhaar आधार|anya अन्य|any अन्य|vibhinna विभिन्न|sahit सहित|sadhan साधन|sansadhan संसाधन|yojna योजना
nirdeshan निर्देशन|nirdeshak निर्देशक|abhiyantriki अभियांत्रिकी|abhiyaantriki अभियांत्रिकी|yantrik यांत्रिक|sanganak संगणक
ankada आँकड़ा|aankda आँकड़ा|aankdon आँकड़ों|pramaan प्रमाण|parikalpana परिकल्पना|vivran विवरण|vivaran विवरण|varnit वर्णित
prastut प्रस्तुत|prastuti प्रस्तुति|adhyayan अध्ययन|lekhak लेखक|shodharthi शोधार्थी|margdarshak मार्गदर्शक|dhanyawaad धन्यवाद
aabhar आभार|aabhaar आभार|krupya कृपया|soochna सूचना|samuh समूह|samooh समूह|sadasyon सदस्यों|pustakon पुस्तकों|chhatron छात्रों
vidyarthiyon विद्यार्थियों|prashnon प्रश्नों|uttaron उत्तरों|niyamon नियमों|deta देता|deti देती|dete देते|leta लेता|lete लेते
gayi गई|aayi आई|hue हुए|rahenge रहेंगे|hoti होती|hote होते|honi होनी|karni करनी|dekhkar देखकर|likhkar लिखकर|padhkar पढ़कर
batana बताना|samjhana समझाना|seekhte सीखते|jaate जाते|jaati जाती|jata जाता|chalna चलना|chalte चलते|rehna रहना|rahna रहना|rehte रहते
rahte रहते|khareedna खरीदना|bechna बेचना|peena पीना|uth उठ|baithna बैठना|milkar मिलकर|sath साथ|hissa हिस्सा|bhaag भाग|ansh अंश
star स्तर|prabandhan प्रबंधन|prashasan प्रशासन|arthik आर्थिक|aarthik आर्थिक|samajik सामाजिक|saamajik सामाजिक|rajnitik राजनीतिक
vaastavik वास्तविक|vastav वास्तव|satat सतत|urjaa ऊर्जा|parmanu परमाणु|aavesh आवेश|dhruv ध्रुव|chumbakiya चुंबकीय|taral तरल
aavartan आवर्तन|sanyojan संयोजन|sanyog संयोग|sanyukt संयुक्त|sanrakshan संरक्षण|sanshodhan संशोधन|sankshep संक्षेप
sankshipt संक्षिप्त|sampadan संपादन|sampark संपर्क|sampoorn संपूर्ण|sampurna संपूर्ण|poorn पूर्ण|purn पूर्ण|karan कारण|kintu किंतु
balki बल्कि|halanki हालाँकि|taaki ताकि|taki ताकि|jabki जबकि|chunki चूँकि|arthaat अर्थात|udaharanarth उदाहरणार्थ|shesh शेष
visheshta विशेषता|yogyata योग्यता|safal सफल|asafal असफल|prayatna प्रयत्न|avsar अवसर|awasar अवसर|uplabdh उपलब्ध|uplabdhi उपलब्धि
anivarya अनिवार्य|upasthit उपस्थित|upasthiti उपस्थिति|anupasthit अनुपस्थित|nivedan निवेदन|avkash अवकाश|prarthna प्रार्थना
mahoday महोदय|mahodaya महोदया|shriman श्रीमान|savinay सविनय|nivas निवास|pata पता|naam नाम|umra उम्र|dinank दिनांक
hastakshar हस्ताक्षर|bhavdiya भवदीय|bhavadiya भवदीय|aadarniya आदरणीय|pranam प्रणाम|suprabhat सुप्रभात|shubhkamnayen शुभकामनाएँ
badhai बधाई|janmdin जन्मदिन|hardik हार्दिक|karykram कार्यक्रम|samaroh समारोह|utsav उत्सव|pratiyogita प्रतियोगिता|vijeta विजेता
pramanpatra प्रमाणपत्र|ayojan आयोजन|aayojan आयोजन|aayojit आयोजित|aamantran आमंत्रण|aamantrit आमंत्रित|mukhya मुख्य|atithi अतिथि
sangoshthi संगोष्ठी|vyakhyan व्याख्यान|karyashala कार्यशाला
`

export const OTHER_WORDS = `
vandana वंदना|sandhya संध्या|chandan चंदन|kundan कुंदन|bhakti भक्ति|mukti मुक्ति|yukti युक्ति|tRipti तृप्ति|divya दिव्य
navya नव्य|bhavya भव्य|kavya काव्य|dhairya धैर्य|shaurya शौर्य|maurya मौर्य|dharmik धार्मिक|chaudhari चौधरी
surendra सुरेंद्र|mahendra महेंद्र|raajendra राजेंद्र|vinod विनोद|manoj मनोज|suresh सुरेश|ramesh रमेश|dinesh दिनेश|umesh उमेश
priya प्रिया|supriya सुप्रिया|tripaaThee त्रिपाठी|trishool त्रिशूल|trikoN त्रिकोण|chakra चक्र|vakra वक्र|sankaT संकट|kankaN कंकण
pankh पंख|shankh शंख|jhanDaa झंडा|DanDaa डंडा|anDaa अंडा|lengoT लेंगोट|ghanaghor घनघोर|dhamaakaa धमाका|chamak चमक|chamakna चमकना
jhilmil झिलमिल|tamtam तमतम|bhaTakna भटकना|khisakna खिसकना|sarakna सरकना|bahakna बहकना|gudgudi गुदगुदी|kilakaaree किलकारी
chhalaang छलांग|palang पलंग|patang पतंग|surang सुरंग|umang उमंग|ghamanD घमंड|paakhanD पाखंड|lagan लगन|magan मगन|gagan गगन
pavan पवन|saavan सावन|kaaran कारण|kanchan कंचन|nirjan निर्जन|durjan दुर्जन|sajjan सज्जन|ujjwal उज्ज्वल|nirmal निर्मल
komaltaa कोमलता|vaaNee वाणी|veeNaa वीणा|praaN प्राण|baaN बाण|paaThshaalaa पाठशाला|Dhol ढोल|Dholak ढोलक|Damaroo डमरू
Tokri टोकरी|Topiyaan टोपियाँ|rakshaasootra रक्षासूत्र|haathon हाथों|raaton रातों|khaayaa खाया|sooraj सूरज|dhool धूल|meel मील
jheel झील|teer तीर|peer पीर|kheer खीर|cheer चीर|heera हीरा|jeera जीरा|kheera खीरा|moo~g मूँग|soorajmukhee सूरजमुखी
bhoomi भूमि|bhoot भूत|doot दूत|sapoot सपूत|kaThputlee कठपुतली|khaTmal खटमल|chaTnee चटनी|machhuaaraa मछुआरा|aa~gan आँगन
maanav मानव|daanav दानव|raakshas राक्षस|saadhaaraN साधारण|vishvasaneeya विश्वसनीय|dayaneeya दयनीय|poojaneeya पूजनीय
maanaveeya मानवीय|svargeeya स्वर्गीय|uttam उत्तम|sattaa सत्ता|chaTTaan चट्टान|gaTThaa गट्ठा|laDDoo लड्डू|aDDaa अड्डा
chhappar छप्पर|khappar खप्पर|chappal चप्पल|thappaR थप्पड़|dhakkaa धक्का|sikkaa सिक्का|makkhee मक्खी|jhakkee झक्की
niHshulk निःशुल्क|duHkh दुःख|praataHkaal प्रातःकाल|ha~s हँस|chaa~d चाँद|daa~v दाँव|sa~bhaal सँभाल|saMyog संयोग|saMsaar संसार
saMhaar संहार|aMsh अंश|haMs हंस|k^yaa क्या|aslee असली|naklee नकली|maslaa मसला|faislaa फैसला|zameen ज़मीन|faraaz फ़राज़
`

export const readList = (text: string) =>
  text
    .split(/[|\n]/)
    .filter(Boolean)
    .map(entry => entry.trim().split(' ') as [string, string])
