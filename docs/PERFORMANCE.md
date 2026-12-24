# A reproducible synthetic measurement

These are observations from **one run per case**, not a speed guarantee, peak-memory measurement, production workload, or cross-machine comparison. They were collected on 24 December 2026 (Europe/Istanbul), Windows x64, Node 24.19.0, AMD Ryzen 7 3800X (16 logical CPUs).

After installing development dependencies and building:

```sh
npm ci --ignore-scripts
npm run build
node scripts/benchmark.mjs
```

The script asserts each case's actual decision, then writes environment, elapsed time, output sizes, memory snapshots and the source bundle SHA-256 to `.tmp/benchmark/receipt.json`.

| Case | CSV bytes | Validation | JSON bytes | Issue CSV bytes |
| --- | ---: | ---: | ---: | ---: |
| 10,000 unique rows; ID, exact decimal and explicit date | 300,013 | 886.95 ms | 1,537,085 | 65 |
| 400 rows sharing one key, all rejected | 10,813 | 28.10 ms | 291,267 | 39,240 |

JSON/CSV export together took 6.02 ms and 7.23 ms respectively. RSS snapshots before/after the first case were 60,235,776 / 94,064,640 bytes; the second started with the first case's process still alive. Garbage collection and other processes affect these snapshots. They do not measure peak RSS or attribute all memory to this library.

The default budget is 10,000 data rows. This benchmark does not establish that every allowed combination of maximum rows, columns, field length or unique constraints has the same runtime/memory cost. Synchronous parsing is bounded by input limits; normalization and duplicate checks yield cooperatively. Use worker isolation when the calling application needs main-thread responsiveness.

Complete duplicate membership is stored once per group, and only its first issue carries the relationship list. A regression test also bounds JSON and CSV sizes for the 400-row case while requiring all members to be rejected. No group is truncated for this optimization.

## Türkçe

Tablo aynı cihazdaki her senaryo için **tek gerçek ölçümü** gösterir; üretim performansı, en yüksek bellek veya bütün platformlarda hız garantisi değildir. Yukarıdaki komutlar sentetik veriyi tekrar üretir. 10.000 benzersiz kayıt geçerli, aynı anahtarlı 400 kaydın tamamı hatalı olmalıdır. Betik bu kararları doğrular ve gerçek süre/boyut/ortam bilgilerini kaydeder.

RSS değerleri yalnız ölçüm anındaki süreç belleğidir. Garbage collection ve diğer süreçler sonucu etkiler. Tavan sınırların bütün birleşimleri ölçülmüş değildir. Tam duplicate grubu korunur; rapor küçültülürken kayıt üyeleri atılmaz.
