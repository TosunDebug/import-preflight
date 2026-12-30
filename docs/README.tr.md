# Import Preflight — Türkçe

[![CI](https://github.com/TosunDebug/import-preflight/actions/workflows/ci.yml/badge.svg)](https://github.com/TosunDebug/import-preflight/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../LICENSE) [![npm](https://img.shields.io/npm/v/%40tosundebug%2Fimport-preflight)](https://www.npmjs.com/package/@tosundebug/import-preflight)

İçe aktarmadan önce CSV dosyasındaki hatalı değerleri ve tekrarlanan anahtarları bulun. [Kurulumdan](#kurulum) sonra paketteki örneği çalıştırın.

```text
# invalid.csv (amount "invalid", id 0007 iki kez)
id;amount;day
0007;1.234,5600;01/02/2026
0007;invalid;01/02/2026
0008;0,01;29/02/2024

$ npx --no-install import-preflight --input node_modules/@tosundebug/import-preflight/examples/invalid.csv --config node_modules/@tosundebug/import-preflight/examples/config.json --format csv
severity,code,row,line,lineEnd,column,field,relatedRows,message
error,INVALID_DECIMAL,3,3,3,2,amount,,Use the declared decimal and grouping separators.
error,DUPLICATE_KEY,2,2,2,1,id,2;3,The configured unique key is repeated in these records.
error,DUPLICATE_KEY,3,3,3,1,id,,The configured unique key is repeated in these records.
```

CSV verisini içe aktarma işleyicinize vermeden önce kontrol edin: açık ondalık/tarih biçimleri, hassasiyeti koruyan sayı metinleri, tam duplicate grupları ve kaynak konumları.

[API ve yapılandırma](API.md) · [English](../README.md) · [Sınırlar](NOT_SUPPORTED.md)

## Neden?

CSV parser dosyayı ayrıştırır; genel doğrulayıcı değerleri kontrol eder. Import Preflight bunları dar bir içe aktarma sözleşmesinde birleştirir: başlığın hangi alan olduğu, sayının/tarihin nasıl yorumlandığı, çakışan anahtarların bütün üyeleri ve düzeltilmesi gereken kayıtlar.

[CSV Parse](https://csv.js.org/parse/) ve [CSV Stringify](https://csv.js.org/stringify/) kullanılır. Bu araçların yerini alma veya onların yapamayacağı bir icat olma iddiası yoktur. Uygulamanızda bu politikalar ve raporlama zaten varsa mevcut parser yeterli olabilir.

## Kurulum

Proje dizininde Node.js 22 veya üstüyle şu komutu çalıştırın.

```sh
npm install @tosundebug/import-preflight
```

CLI’yi yalnız yerel geliştirmede veya CI’da kullanacaksanız `--save-dev` ekleyin. Yayımlanan sürümler için [npm](https://www.npmjs.com/package/@tosundebug/import-preflight), sürüm arşivleri için [GitHub sürümleri](https://github.com/TosunDebug/import-preflight/releases) sayfasına bakın.

### Kaynaktan derleme seçeneği

```sh
git clone --depth 1 --branch v0.3.0 https://github.com/TosunDebug/import-preflight.git
cd import-preflight
npm ci --ignore-scripts
npm pack
cd ../your-project
npm install ../import-preflight/tosundebug-import-preflight-0.3.0.tgz
```

`npm install github:TosunDebug/import-preflight` kullanmayın: komut başarıyla biter ama derlenmiş `dist/` kurmaz.

Node ESM ve CommonJS desteklenir. Tarayıcı için paketlenmiş ESM giriş noktası `@tosundebug/import-preflight/browser` adresindedir. İki doğrudan runtime bağımlılığı MIT lisanslıdır; gömülü Buffer polyfill içinde MIT ve BSD bildirimleri bulunur. Tam metinler NOTICE dosyasında korunur.

## Hızlı başlangıç

Örneği `preflight.mjs` adıyla kaydedin ve `node preflight.mjs` komutunu çalıştırın.

```js
import { validateCsv } from "@tosundebug/import-preflight";

const report = await validateCsv(
  "id;amount;day\n0007;1.234,5600;01/02/2026\n",
  {
    delimiter: ";",
    schema: [
      { name: "id", type: "string" },
      { name: "amount", type: "decimal" },
      { name: "day", type: "date" }
    ],
    numberFormat: { decimalSeparator: ",", groupSeparator: "." },
    dateFormat: "dmy",
    uniqueBy: [["id"]]
  }
);

console.log(report.status); // valid
console.log(report.rows[0].values);
// { id: "0007", amount: "1234.56", day: "2026-02-01" }
```

Tam sayılar ve ondalıklar, çok büyük değerler dahil, **metin** döner. Görünüm amaçlı sıfırlar standartlaştırılır; sayısal hassasiyet korunur. String olarak tanımlanmış kimlik alanlarında baştaki sıfırlar kalır. Şemada decimal veya date varsa ilgili biçim zorunludur; tahmin yapılmaz.

Dosyanın tamamını aktarmak için `report.complete === true && report.status === "valid"` koşulunu doğrulayın. Tamamlanmış invalid raporda tek başına kabul edilmiş satırlar bulunabilir; kütüphane onları aktarma kararı vermez.

## CLI

Paket kurulduktan sonra:

```sh
npx --no-install import-preflight --input node_modules/@tosundebug/import-preflight/examples/valid.csv --config node_modules/@tosundebug/import-preflight/examples/config.json
npx --no-install import-preflight --input node_modules/@tosundebug/import-preflight/examples/invalid.csv --config node_modules/@tosundebug/import-preflight/examples/config.json --format csv
```

Bu depoda build sonrasında:

```sh
node dist/cli.js --input examples/valid.csv --config examples/config.json
node examples/demo.mjs
```

İlk komut 0 döner. Hatalı örnek 1 döner ve tekrar eden anahtarın bütün üyelerini gösterir. Varsayılan JSON ve CSV tanılaması hücre değerlerini içermez. `--include-values` normalleştirilmiş değerleri açıkça JSON çıktısına ekler. CSV yalnız hata metadata'sıdır; formül gibi başlayabilecek alanlar escape edilir. Dosya isterseniz stdout'u siz yönlendirin. CLI girdiyi değiştirmez, kendiliğinden rapor dosyası oluşturmaz, DB veya ağ kullanmaz.

| Çıkış | Anlam |
| --- | --- |
| 0 | Eksiksiz ve geçerli veri |
| 1 | Hatalı veri veya girdi bayt sınırı |
| 2 | Kullanım, yapılandırma veya dosya IO hatası |
| 130 | İşbirlikçi iptal |

## Davranışlar

- `trim` veya `trim-lowercase` seçilmedikçe başlık eşlemesi tamdır. Alias açıkça tanımlanır. Aynı başlık veya aynı alana çoklu eşleme dosyayı reddeder; sessiz yeniden adlandırma yoktur.
- Alanlar varsayılan olarak zorunludur. Optional eksik/boş hücre `null` olur; gerçek `null` metni metin kalır. Trim isteğe bağlıdır ve hücreyi değiştirince uyarı üretir.
- Sayı grupları seçilen profille tam eşleşir. Tarihler yalnız `iso` (YYYY-MM-DD), `dmy` (DD/MM/YYYY), `mdy` (MM/DD/YYYY) biçimlerindedir; geçerli takvim tarihi zaman dilimi dönüşümü olmadan kontrol edilir.
- Duplicate grubundaki bütün satırlar reddedilir. Başka alanı hatalı olsa bile geçerli anahtar gruba katılır. Null/hatalı anahtar bileşenleri grup oluşturmaz. Karşılaştırma için trim/küçük harf açık tercihtir ve dönen değerleri değiştirmez.
- `row` başlık 1 dahil mantıksal CSV kaydıdır; `line`/`lineEnd` fiziksel satırlardır; `column` karakter konumu değil CSV alan sırasıdır.
- Sözdizimi, başlık, encoding, kaynak sınırı ve iptal hataları `complete: false` ve sıfır kabul edilmiş satır döndürür. Bu, **kısmi kabul olmadığı** anlamına gelir; kaynak dosyada sıfır satır bulunduğu iddiası değildir.
- Raporlar deterministiktir. Otomatik log veya telemetri yoktur. API sonucu normalleştirilmiş veri içerir; saklama ve paylaşım çağıranın kontrolündedir.

Tam duplicate grupları `duplicates` alanındadır; grubun ilk hatası ayrıca `relatedRows` taşır. Diğer üyelerde hata korunur, bütün grup tekrar yazılmaz; böylece rapor boyutu grup üyeliğiyle doğrusal büyür.

## Sınırlar ve iptal

Varsayılanlar: 5 MiB UTF-8, 10.000 veri satırı, 64 kolon, 65.536 kayıt UTF-16 birimi, 16.384 hücre UTF-16 birimi, 1.000 hata/uyarı. Sınırlar yalnız belgelenmiş tavanlara kadar değişir. Kayıt uzunluğu CSV sözdizimini ve içerideki yeni satırları kapsar; kayıt sonlandırıcısını kapsamaz.

Üçüncü API argümanı `{ signal: controller.signal }` olabilir. Normalleştirme ve duplicate indeksleme her 256 kayıtta olay döngüsüne döner. Sınırlandırılmış parser senkrondur; tek parser çağrısı ortasından kesilemez. Gerektiğinde tarayıcı girişini kendi worker'ınızda kullanın.

## Desteklenen kapsam

0.1 sürümü **yalnız CSV**, isteğe bağlı BOM içeren UTF-8 destekler. XLSX/XLS, otomatik locale/encoding/delimiter, keyfi doğrulama kodu/regex, zaman dilimleri, Excel seri tarihleri, DB duplicate kontrolü, streaming, UI sihirbazı ve otomatik import yoktur. [Ayrıntılı sınırlar](NOT_SUPPORTED.md).

## Geliştirme ve kanıt

```sh
npm ci --ignore-scripts
npm run check
npm run test:package
npx --no-install playwright install chromium
npm run test:browser
```

Paket testi yeni yerel arşivi izole tüketiciye kurar; ESM, CommonJS, sıradan .js, iki TypeScript modülü, kurulan binary ve örneği kontrol eder. Boş npm yapılandırması kullanır, yayın yapmaz. Tarayıcı testi yeni headless Chromium bağlamında loopback üzerinden paketlenmiş API'yi çalıştırır; mobil/cihaz veya görsel UI onayı değildir.

CI Node 22/24/26, Windows/Linux ve Chromium için hazırlanmıştır. Workflow dosyası başarılı hosted koşu kanıtı değildir. Sonuçlar kendi kaynak sürümüne aittir. AI desteği [CONTRIBUTING](../CONTRIBUTING.md) içinde açıklanır; ajan incelemesi insan incelemesi diye sunulmaz.

Ölçülmüş sentetik örnekler ve tekrar çalıştırma: [PERFORMANCE.md](PERFORMANCE.md).

MIT. Özel uygulama kaynağı veya gerçek müşteri fixture'ı içermez.

## Standart girdiden CSV

`--input -` UTF-8 CSV verisini standart girdiden okur. Aynı 10 MiB sınırı geçerlidir ve `--include-values` kullanılmadıkça değerler rapora yazılmaz.

```sh
cat input.csv | npx --no-install import-preflight --input - --config schema.json
```

### Kısa CI özeti

JSON çıktısında `--summary` durum, tamamlanma, satır toplamları ve hata kodu sayılarını verir. Satırlar, alan adları, değerler ve tekrar grupları yazılmaz. `--include-values` veya CSV çıktısıyla birlikte kullanılamaz. Girdinin tamamı yine ayrıştırılır ve doğrulanır.

```sh
npx --no-install import-preflight --input input.csv --config schema.json --summary
```

## Ücretli tamamlayıcı

[CSV Studio](https://tools.webboss.com.tr/tr/tools/csv-studio) bu projeden ayrı, ücretli bir üründür. Tedarikçi fiyat listesini yalnız değişenleri içeren yükleme dosyasına çevir. Satış henüz açılmadı. Bu depo ücretsiz ve MIT lisanslı kalır.
