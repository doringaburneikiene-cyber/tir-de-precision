# Idėjos ateičiai (aptarta, dar nedaryta)

## Greitas žymėjimas treniruojantis vienam (aptarta 2026-12-10)
Problema: treniruojantis vienam nepatogu po kiekvieno metimo traukti telefoną.

1. **Greito žymėjimo režimas** (siūlyta daryti pirmiausia)
   - Keturi dideli mygtukai 5 / 3 / 1 / 0 per visą ekraną, metimai sustoja eilutėje viršuje, „Liko N“.
   - Detalės (tiesiai / prieš, per trumpai / per toli / kairėn / dešinėn) neprivalomos – paspaudus skrituliuką eilutėje.
   - Mygtukai „Atšaukti“ ir „Balsu“.
   - Klausimas: įjungti jungikliu treniruotės metu ar tik „Pratimui“ (pilna serija liktų kaip dabar).
   - Kompromisas: be detalių Karo gauna mažiau informacijos apie klaidų kryptis.
   - Maketas buvo parodytas pokalbyje.
2. **Balsu, keli metimai iš karto**: „penki tiesiai, trys, nulis per trumpai“ → įrašo ir garsiai pakartoja.
   Android Chrome palaiko lietuvių kalbą (reikia interneto); iPhone – patikrinti. Patikimiau „paspaudi ir kalbi“.
3. **Balsas per Bluetooth ausinukus**: ausinuko paspaudimas (Media Session „play/pause“) → klauso → patvirtinimas į ausį.
   Reikia išbandyti su konkrečiais ausinukais; Google Play programėlėje patikimiau.
4. **Išmanusis laikrodis** (Wear OS / Apple Watch) – 4 mygtukai; didžiausias darbas, vėlesniam laikui.

Siūlyta tvarka: 1 → išbandyti 2–3 Samsung telefone → 4.

## Kita
- iPhone App Store versijoje išjungti „Shake to Undo“ (applicationSupportsShakeToEdit = false).
- Jei Karo atsakymai dažnai nutrūksta – perkelti trenerį į Netlify Edge funkciją (be laiko ribos).
- Google prisijungimas Android programėlėje (deep link) – kartu su Google Play mokėjimais.
- Google Play Data safety: pažymėti anonimišką statistiką (App interactions, analytics, optional).

## Reklama nemokamoje versijoje (aptarta 2026-12-10)
- Vieta: nemokamos versijos pradžioje virš žalio „Pro“ mygtuko; taip pat rezultatų lange po varžybų.
- Siūlyta: **savi rėmėjai** (rutulių gamintojai / parduotuvės, klubai, turnyrai, federacija) – kortelė su logotipu, tekstu, nuoroda;
  valdoma admin puslapyje (rėmėjas, tekstas, nuoroda, kalba / šalis, tik nemokamoje versijoje). Be sekimo – privatumo politikoje 1 sakinys.
- Alternatyva: Google AdMob / AdSense – mažos pajamos nišinei auditorijai, reikia sutikimo lango (CMP), Data safety „Advertising ID“, mažai kontrolės dėl turinio.

## Karo mokosi iš to, kas padeda (kai bus daugiau žaidėjų)
- Dabar Karo kiekvienam žaidėjui atsako tik pagal jo paties duomenis; iš kitų žaidėjų nesimoko (Anthropic API duomenų mokymui nenaudoja).
- Idėja: programėlė anonimiškai (be vardų) skaičiuoja, po kokių Karo pratimų rezultatai ties tuo atstumu / rungtimi pagerėja ir po kokių ne
  (pvz., „platesnis mostas ant 9 m → vidurkis +8 %“). Geriausiai veikiančius pratimus periodiškai įrašome į Karo taisykles (coach.mjs SYSTEM),
  kad jis dažniau siūlytų tai, kas realiai padeda.
- Kada: kai bus bent kelios dešimtys aktyvių Pro žaidėjų (kitaip statistika nepatikima).
- Prieš įgyvendinant: papildyti privatumo politiką (LT/EN/FR/IT/ES/DE) ir duoti galimybę atsisakyti nustatymuose.

## Draugų skaičiaus riba (vėliau)
- Bendra riba, pvz., 100 draugų – kad draugų lyga ir sąrašai visada veiktų greitai. Dabar neaktualu.
- Jau padaryta: ne daugiau kaip 20 neatsakytų išsiųstų draugystės prašymų vienu metu.

## Skirtukas „Draugai“ ir iššūkiai (PADARYTA 2026-12-15; profilis liko apačioje, istorija – treniruotės ekrane)
- Profilis – į viršų (avataras šalia ⚙); apačioje vietoj „Profilis“ – „Draugai“.
- Draugai: viršuje Iššūkiai, po jais draugų sąrašas (+ pridėti pagal el. paštą, „Ką mato“), apačioje žaidėjai, su kuriais treniruojamasi tame pačiame telefone.
- Iššūkis: kūrėjas pasirenka matą (taškų suma / vidurkis / geriausia serija / treniruočių dienos), trukmę 7 arba 30 d. nuo sukūrimo, kviečia draugus; pakviestieji priima arba atsisako; lentelėje – tik sutikę; rezultatai iš dalyvių telefonų; pabaigoje nugalėtojas ir 👏.
- Dalyvaujant iššūkyje kiti dalyviai mato to iššūkio rezultatą (kvietime aiškiai parašyta).
- Dabartinė draugų lyga keičiama iššūkiais. Reikės naujos lentelės (schema.sql).

## Pro bandomasis mėnuo (įjungiant mokėjimus)
- Nemokamoje versijoje mygtukas „Išbandyti Pro – 1 mėn. nemokamai“ jau yra. Kol paywall išjungtas, Pro atidaromas visiems.
- Įjungus paywall reikės tikro bandomojo laikotarpio: serveryje (lic.mjs / entitlements) 30 d. „trial“ vienai paskyrai, o Google Play – prenumeratos nemokamas laikotarpis.
