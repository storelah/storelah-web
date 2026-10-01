# Malaysian short-utterance test set (30 items) and harness

Use this to measure any speech-to-text provider (Qwen3-ASR first) instead of trusting language lists. No measured WER exists yet.

Normalisation, applied to reference and hypothesis alike: lowercase; NFKC; strip punctuation except the decimal point; spoken numbers (English and Malay) to digits; `<n> ringgit` and `rm <n>` to `rm<n>`; `ringgit <m> sen` to `.<m>`; kilo/kilos to `kg`; kilometer to `km`; minutes/mins to `minit`; brand aliases (Touch n Go, TNG to `tng`; Lotus's to `lotus`); collapse whitespace.

| # | Domain | Spoken | Normalised reference |
| --- | --- | --- | --- |
| 1 | finance | nasi lemak, five ringgit | nasi lemak rm5 |
| 2 | finance | beli sayur lima puluh ringgit kat pasar | beli sayur rm50 kat pasar |
| 3 | finance | grab ke KLCC twelve ringgit | grab ke klcc rm12 |
| 4 | finance | topup Touch n Go fifty ringgit | topup tng rm50 |
| 5 | finance | bayar bil TNB seratus dua puluh tiga ringgit | bayar bil tnb rm123 |
| 6 | finance | petrol RON95 eighty ringgit at Petronas | petrol ron95 rm80 at petronas |
| 7 | finance | transfer to mak two hundred ringgit | transfer to mak rm200 |
| 8 | finance | kopi peng at mamak two fifty | kopi peng at mamak 2.50 |
| 9 | finance | Shopee order sembilan belas ringgit sembilan puluh sen | shopee order rm19.90 |
| 10 | finance | parking Mid Valley six ringgit | parking mid valley rm6 |
| 11 | gym | chest day, bench 60 kilos 3 sets of 8 | chest day bench 60 kg 3 sets of 8 |
| 12 | gym | squat seratus kilo lima kali lima | squat 100 kg 5 kali 5 |
| 13 | gym | lari lima kilometer dalam tiga puluh minit | lari 5 km dalam 30 minit |
| 14 | gym | deadlift one twenty for three reps | deadlift 120 for 3 reps |
| 15 | gym | leg day tadi, lunges four sets | leg day tadi lunges 4 sets |
| 16 | gym | pull up sepuluh kali, dah penat gila lah | pull up 10 kali dah penat gila lah |
| 17 | gym | bicep curl 12 kg twelve reps three sets | bicep curl 12 kg 12 reps 3 sets |
| 18 | gym | jogging kat Taman Tasik empat puluh lima minit | jogging kat taman tasik 45 minit |
| 19 | meal | breakfast roti canai dua keping, teh tarik satu | breakfast roti canai 2 keping teh tarik 1 |
| 20 | meal | lunch chicken rice at Ipoh, plus lime juice | lunch chicken rice at ipoh plus lime juice |
| 21 | meal | dinner mee goreng mamak with telur mata | dinner mee goreng mamak with telur mata |
| 22 | meal | snack kuih lapis tiga keping | snack kuih lapis 3 keping |
| 23 | meal | makan char kuey teow kat Penang, sedap gila | makan char kuey teow kat penang sedap gila |
| 24 | meal | minum air kosong dua liter hari ni | minum air kosong 2 liter hari ni |
| 25 | shopping | beli baju kat Uniqlo dua helai, seratus lima puluh | beli baju kat uniqlo 2 helai 150 |
| 26 | shopping | groceries at Lotus's one hundred and twenty ringgit | groceries at lotus rm120 |
| 27 | shopping | order Lazada power bank tiga puluh sembilan ringgit | order lazada power bank rm39 |
| 28 | shopping | beli durian Musang King kat Raub, one kilo eighty ringgit | beli durian musang king kat raub 1 kg rm80 |
| 29 | todo | reminder esok bayar PTPTN before lima petang | reminder esok bayar ptptn before 5 petang |
| 30 | todo | todo: renew roadtax and call Along about the kenduri Saturday | todo renew roadtax and call along about the kenduri saturday |

## Harness

1. Record 4 to 6 speakers (Malay-first and English-first) reading all 30 on a phone mic, 16 kHz mono WAV, quiet and café conditions; manifest of clip id, speaker, condition, utterance id, reference.
2. Send each clip 3 times per provider through `src/lib/ai/asr.ts` (or another adapter) to measure determinism.
3. Metrics (Python `jiwer`): WER and CER after normalisation; slot accuracy (exact match on the amount/quantity the app stores); language-switch error rate; determinism; p50/p95 latency from Singapore.
4. Rank by slot accuracy, then WER on code-switched items (3, 6, 11, 14, 16, 20, 25, 28, 29, 30), then p95 under 1 s, then cost.

The `captures` table already stores transcript and timings, so once the app is used with real voice the same metrics can be computed from production data.
