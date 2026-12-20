# Dokil

An Android app for paying someone you meet in person. Money can be sent by holding two phones back to back, or locked first and paid out when the two people meet.

It runs on Stellar testnet. The money in it is test money.

**Android app:** [Dokil 1.0.0](https://github.com/TyronVT/dokil/releases/tag/v1.0.0). Touch needs two Android phones with NFC. Without it, pay with a QR code.

**Video:** [Dokil demo on YouTube](https://youtu.be/ntdNCHnqKZQ)

## Transactions on testnet

| What happened | Amount | Transactions |
|---|---|---|
| Payment from one person to another | 0.62 USDC | [Payment](https://stellar.expert/explorer/testnet/tx/d434abd5f4c131c27bc9b89276ba532ffd8f5a2d448aa660cb6c797621766d1a) |
| Deal paid out to the seller | 38.97 USDC | [Lock](https://stellar.expert/explorer/testnet/tx/f57f6558bdea30d6a6c5204a37ac0dff8b85a8e0e5eabd15e86c3140254b9acd), [collector's approval](https://stellar.expert/explorer/testnet/tx/3411391aa1a7efa8c751d54c078e8267bfe8f6082b50409c9588ee15b411bac9), [release](https://stellar.expert/explorer/testnet/tx/0cf903086dd013eb9533b8fd618e92deadb0abce88ac1540d9ef0f497cb47196) |
| Deal refunded to the payer | 1.56 USDC | [Lock](https://stellar.expert/explorer/testnet/tx/8755a2aba31752bf4673583dda1b1fea5916a2f37dae31c65c55c9856d11d1dd), [refund](https://stellar.expert/explorer/testnet/tx/534b4cb6b7ec6801345fe106f0e3fba8437313a3abb0cf27ed1d1728b6bfbda7) |

## How a deal works

1. The seller makes a deal with a title, a price in their own currency and a time to meet by, and shares its code.
2. The payer opens the code from anywhere, chooses who collects the item, and locks the money with a fingerprint.
3. The seller and the collector meet. The collector looks the item over, then they hold their phones back to back.
4. The collector confirms with a fingerprint, the server checks the touch and adds its signature, and the seller is paid.
5. If nobody meets in time, the payer takes the money back. The seller can also cancel before the touch, which refunds the payer.

The same touch also sends money directly from one person to another.

## How it fits together

```
Phone A (Android app)  <── NFC ──>  Phone B (Android app)
      │                                   │
      └────────── HTTPS + live updates ───┘
                        │
              Supabase: Postgres, Auth, Realtime
              One Edge Function: `api` (Hono)
                 ├── Stellar testnet RPC     send and check payments
                 ├── Trustless Work API v1 (testnet)
                 └── Reflector, mainnet, read only
```

One phone acts as a contactless card and the other reads it. The reader sends 32 random bytes and the card answers with an HMAC made from a key that only that phone and the server know. The server accepts each touch once. The native code is in [`modules/dokil-nfc`](modules/dokil-nfc/android/src/main/java/expo/modules/dokilnfc), and the check is in [`lib/touch.ts`](supabase/functions/api/lib/touch.ts).

## Stellar tools

| Tool | What it does here | Where |
|---|---|---|
| Stellar and USDC | Each phone has its own Stellar account, and its key is protected by the fingerprint. Payments are in USDC and are tied to the touch by their memo | App: [`src/lib/wallet.ts`](src/lib/wallet.ts), [`src/lib/stellar.ts`](src/lib/stellar.ts). Server: [`lib/stellar.ts`](supabase/functions/api/lib/stellar.ts), [`features/payments.ts`](supabase/functions/api/features/payments.ts) |
| Trustless Work, version 1 | Holds the locked money in an escrow contract. The collector approves and the server releases, so neither can do it alone | [`lib/escrow.ts`](supabase/functions/api/lib/escrow.ts), [`features/deals.ts`](supabase/functions/api/features/deals.ts) |
| Reflector | Gives the exchange rate between the seller's currency and USDC. It is read from mainnet, because the testnet feed has fewer currencies | [`lib/rates.ts`](supabase/functions/api/lib/rates.ts) |

## Trust and limits

**What the escrow guarantees**

- The collector alone cannot release the money, and the server cannot release it without the collector.
- A copied link or screenshot cannot release the money.

**What it does not**

- The contract sees two signatures. It does not see the touch. Our server checks the touch before it adds the second signature.
- In this version our server also holds the key that settles disputes, which is how refunds work. It could misuse that key. On mainnet it belongs with an independent party.
- Two people with special equipment could relay an NFC signal over a distance.
- The collector or the seller can open a dispute without our app. Before the approval, that only leads to a refund. After it, the release fails, the app shows that the deal is on hold, and a person has to settle it.
- Trustless Work keeps 0.3% of every release and every refund. The app shows the amount after the fee.
- Losing the phone loses the wallet, and so does changing the fingerprints on it. There is no backup yet.
- Rates are refused when they are over an hour old. The deal can then be priced in US dollars.

## Run it

You need Docker, the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), Node, the Android SDK, and a version 1 testnet key from [Trustless Work](https://docs.trustlesswork.com/trustless-work). Touching needs two Android phones with NFC. On an emulator, direct payments use a QR code, and deals can be made and locked but not handed over.

Expo Go cannot load the NFC code, so the app has to be built.

```sh
npm install

# 1. Database, sign-in and live updates, on ports 55321 to 55323
supabase start

# 2. Server accounts. Put TW_API_KEY=<id.secret> in .env first.
#    Funds four testnet accounts and writes supabase/functions/.env, which git ignores.
npx deno run --allow-all --env-file=.env scripts/setup-keys.ts

# 3. The API. Leave it running.
supabase functions serve
```

Create `.env.local` with the publishable key that `supabase status` prints:

```
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321
EXPO_PUBLIC_SUPABASE_KEY=<publishable key>
```

Then, in another terminal, for each phone or emulator:

```sh
# Lets the phone reach the API on this computer. Repeat it after reconnecting the cable.
# With more than one device, add -s <serial> after adb. `adb devices` lists them.
adb reverse tcp:55321 tcp:55321

npx expo run:android --device
```

The phone needs a fingerprint enrolled. A new wallet gets 3 test USDC.

Building for Android needs Java 17 or 21. Java 25, which newer Android Studio versions bring, stops Gradle.

### iPhone

An iPhone pays and receives with QR codes and deal codes with any phone. Two iPhones (iPhone 11 or later) can also touch: an iPhone cannot act as an NFC card for another app, so they measure their distance with Nearby Interaction and exchange the same proof once they are held together. An iPhone and an Android phone cannot touch each other.

You need a Mac with Xcode 16.1 or later, CocoaPods, and Face ID or Touch ID set up on the iPhone. Turn on Developer Mode on the iPhone, put it on the same Wi-Fi as the Mac, then:

```sh
npx expo run:ios --device
```

In development the app reaches the local API through the Mac's Wi-Fi address, the one it loads the app from, so `adb reverse` is not needed. The first install with a free Apple ID works for 7 days.

## Release APK

A release build refuses plain http, so it needs a hosted Supabase project.

```sh
# 1. In the Supabase dashboard: new project, anonymous sign-ins on (about 30 an hour), email sign-up off.
supabase link --project-ref <ref>
supabase db push
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy api

# 2. The https URL and the publishable key of that project go in .env.production.local, with the same
#    two names as in .env.local. It wins over .env.local in a release build, and git ignores it.
#    Add EXPO_PUBLIC_SUPABASE_REGION, the region of the project's database, such as eu-west-1. Without
#    it the function runs near the phone instead, and a payment takes more than twice as long.

# 3. Generate the Android project again so it has every setting from app.json, then build.
npx expo prebuild -p android --clean
npx expo run:android --variant release
```

Do not push `supabase/config.toml` to the hosted project. Its sign-in limit is set high for the tests.

## Tests

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | Types in the app |
| `npx deno test --allow-all --config supabase/functions/api/deno.json supabase/functions/api/tests` | The server's rules, such as forged and reused touches and changed payments. Needs `supabase start`. Uses the real local database, with stand-ins for Stellar, the escrow service and the rates |
| `npx deno run --allow-all --env-file=.env scripts/try-escrow.ts` | Releases one escrow and refunds another on testnet |
| `npx deno run --allow-all --env-file=.env.local scripts/try-app.ts` | Plays a payment, a released deal and a refunded deal against the running API on testnet. It computes the touch in code, without NFC |

The timing of the touch animation can be judged in a browser by opening [`design/touch-preview.html`](design/touch-preview.html). The icon and the sounds are made by [`scripts/make-icons.mjs`](scripts/make-icons.mjs) and [`scripts/make-sounds.mjs`](scripts/make-sounds.mjs).

## What is next

- Paying by touch from an iPhone, which can read an Android phone that receives
- Moving a wallet to a new phone
- Mainnet, with an independent party holding the dispute key
- Partners for turning the money into cash
