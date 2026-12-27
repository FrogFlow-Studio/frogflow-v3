# Settings: payment and delivery

keywords: delivery, pickup, deposit, prepayment, time slots, closed days, delivery zones, free delivery, minimum order, payment reminder, robokassa, kaspi, apipay, prodamus, sbp, stripe, crypto, telegram stars, receipt recognition, card payment
group: guide
order: 410

The "Payment and delivery" topic on the [Payment and settings](/admin/settings) page: how the buyer receives a physical order, how much they pay and which online payment methods are connected. The payment provider cards (Robokassa, Kaspi, Stripe, Prodamus, cryptocurrency, Telegram Stars) are seen and changed by the owner only; everything else by the owner and administrators.

## Physical goods: fulfilment and payment {#fulfillment}

Applies only to physical orders (cakes, flowers, goods with delivery). It does not affect digital products. All fields are saved with one "Save" button.

## Pickup and delivery {#ful-pickup}

The "Pickup" and "Delivery" checkboxes are the ways of receiving the order the buyer can choose. Both are on by default. Untick the one you do not need, and the buyer will not be able to choose it.

## Payment for physical orders {#ful-payment}

- "Full prepayment by receipt": the buyer pays for the whole order and sends a receipt.
- "Deposit by receipt, balance on pickup": first the buyer pays a deposit (the "Deposit, % of total" field, 30 by default), the rest on receipt of the order.
- "Payment on pickup, no receipt": the order is placed without payment, the buyer pays on receipt.

## Time slots, closed days and limits {#ful-calendar}

"Time slots": one per line, for example "10:00–12:00". The buyer chooses a time after the date. Empty means date only.

"Closed weekdays" and "Closed dates" (one per line, "31.12.2026", or a range "30.12.2026–03.01.2027"). On these days the buyer cannot choose to receive the order, and production time is counted in working days only. You cannot mark all seven days of the week. Past dates are removed automatically.

"Orders per day" and "Orders per slot" are limits. Empty means no limit. Orders with a pickup date are counted, except rejected, cancelled and refunded ones. A buyer's unpaid order without a receipt holds its place for a day. A full date or slot is not offered to the buyer. Orders you enter yourself are not limited. The per-slot limit works only when slots are set.

## Delivery zones {#zones}

Areas with a delivery price. The buyer chooses a zone, and its price is added to the order. Without zones the bot simply asks for the address.

"+ Zone": "Name" (for example "Almaly district"), "Price", "Order", the "Active" checkbox. Unticking hides the zone from buyers.

## Free delivery {#free-delivery}

"General threshold": if the items in the cart after discounts and points cost at least this amount, delivery is free, and the buyer sees in the cart how much is left to add. 0 means no free delivery. Each active zone can have its own threshold; empty means the general one. A gift certificate does not affect the threshold: it is a payment, not a discount.

## Minimum order amount {#min-order}

The bot, the website and the Instagram/WhatsApp shop will not let an order below this amount be placed and will say how much to add. The cart total before discounts is counted. 0 means no minimum. Free products are not blocked by the minimum.

## Payment reminder {#pay-remind}

If an order from the bot, Instagram or WhatsApp is not paid, the bot reminds the buyer of the amount and payment details once, after the chosen time: 1, 2, 3, 6 or 12 hours after checkout. "Don't remind" turns it off. In Instagram and WhatsApp the reminder goes only if the buyer wrote to the shop within the last day: otherwise Instagram and WhatsApp do not allow writing first. Saved immediately.

## Don't remind for doubtful orders {#pay-remind-hold}

On (the default) — the reminder is not sent if the customer has an open request (they asked about another product or sent the receipt to you directly, e.g. in WhatsApp) or placed another order after this one. Instead you get a message "Order #…: payment reminder not sent" with a link to the order, and the order history shows the same note: cancel the order or confirm the payment. A request opened more than 3 days before the order with no new messages does not count. Off — the bot reminds as before.

## Cancel unpaid chat orders {#chat-expire}

Off (by default). If you pick a time — 24, 48, 72 hours or 7 days — an order from the bot, Instagram or WhatsApp that has waited for payment all that time, with no receipt and no payment made, is cancelled: the items go back to stock, the points, promo code and gift card used go back to the buyer, and the order history shows the cancellation. The buyer gets no message. Orders placed before you turned this on are never cancelled — sort them out yourself. An order with a receipt under review or a partial payment is not cancelled. Website orders are always cancelled after a day; this setting doesn't affect them.

## Email after payment (Instagram) {#email-ask}

Materials always come into the chat. "Ask for email after the receipt" on: after the receipt the bot asks for an email and sends a copy there. Off: it does not ask; if the buyer asks to get it by email, the bot asks for the address and sends the email.

## Email is optional {#email-optional}

On (the default): if the buyer answers the email question with “WhatsApp”, “here”, “to Instagram” or “no need”, the bot says once: “The files will come here, in this chat, once the receipt is checked. Email is optional” — and stops asking for an email. If they still send an address, it is saved. Text that looks like an address with a typo (“anna mail.ru”) gets a request to type it in full. Off: such replies come to you as a question.

## Receipt as text {#receipt-text}

Kaspi sometimes blocks screenshots, so the buyer pastes the receipt text from the app: “Оплата совершена 800 ₸ … № чека QR…”. On (the default): the bot treats text as a receipt when it has an operation number, or an amount with a currency together with receipt words (“оплата совершена”, “перевод выполнен”, “получатель”). The buyer gets “Got the receipt, passing it on for checking”, and you get the order notification with the receipt text and the «Подтвердить и выдать» button. The same operation number on another order is not accepted. Automatic checking does not read text: check the payment yourself. “I paid 800 tg” is not a receipt: the bot asks for a screenshot. Off: text at the payment step comes to you as a question.

## Payment and receipts in chat {#pay-chat}

A card for Instagram and WhatsApp. AI, not a word list, understands what the buyer wrote; the message always stays in “Chat”. AI cost is a fraction of a cent per message, within the same daily cap as “Messages without a question” ($0.3 per day per shop). All four switches are on by default. Reply texts are edited in “Settings → Bot texts → Instagram”.

## Payment didn't go through {#pay-failed}

“Don't accept a receipt if the buyer says the payment failed”. The buyer sends a photo captioned “doesn't go through”, or a photo followed by “doesn't go through”, “error”, “declined”. That is a screenshot of an error, not a receipt: the bot replies “It looks like the payment didn't go through. Please try paying again or tell us which bank you use”, the order stays “awaiting payment” and the question comes to you. If the receipt was already recorded (the photo came no more than 15 minutes earlier), it is withdrawn: the order is waiting for payment again, the order history shows “Receipt withdrawn”, and you get a notification “don't confirm until the money arrives”. A photo sent later is a new attempt and is accepted as a receipt. Off — the photo is accepted as a receipt, as before.

## Screenshot won't send {#receipt-text-offer}

“Offer a text receipt if the screenshot won't send”. The buyer writes “the screenshot won't upload”, “I can't send the receipt here”, “can I send it on WhatsApp?”. Once per order the bot replies: “You can do it without a screenshot: copy the full receipt text from your banking app here, with the transaction number and amount” — and accepts that text as a receipt (see “Receipt as text”). If the buyer writes about it again, the message comes to you. Works only when “Accept receipts as text” is on. Off — the bot explains how to attach a screenshot, as before.

## Product number right after an order {#unpaid-number}

“Product number right after an order — about the order first”. Within 30 minutes of an order that isn't paid yet, the buyer types a single digit or number (“3”). More often it answers an earlier question rather than asks for a new product: the bot doesn't open product 003 but replies “Order #N is waiting for payment — how to pay is in the message above. To cancel the order, type “Отмена”. Need another product? Send its number again”. Once per order: the number sent again opens the product. Off — the number opens the product right away.

## Resending an old order {#resend-old}

“Ask before resending an order older than 14 days”. The buyer sent an email or asks for the materials, and the post-payment AI is about to send the email again, but the buyer's last order is older than 14 days. They may be waiting for another material they bought from you directly. The bot asks: “Your last order is #N from 10.09 (…). Send it again to your email? Reply “yes”. If you're waiting for a different material, tell us which one” — and sends the email only after “yes” (within 30 minutes). Any other reply comes to you. Off — the email goes out right away.

## Telegram Stars {#stars}

Available with the "Telegram Stars payments" module. In the Telegram bot the buyer pays with stars in one tap, without cards or payment details. Stars go to the bot's balance; you can withdraw them via Fragment.

"Price of 1 ⭐" is the rate in the shop currency. The order amount is divided by the rate and rounded up. Empty means there is no stars payment button. The rate does not update by itself.

## Robokassa: card payment {#robokassa}

Card payment through your Robokassa account: in the Telegram bot, in Instagram/WhatsApp and on the website. The order is confirmed automatically when Robokassa reports the payment. In Instagram and WhatsApp your Kaspi transfer stays next to “Pay by card” if the payment method has it: the buyer chooses — card (Kaspi Gold works too) with instant confirmation, or Kaspi transfer with a receipt.

1. In your Robokassa account, enter the Result URL, Success URL and Fail URL from the card, the POST method and the MD5 algorithm.
2. Choose "Merchant country": "Kazakhstan (robokassa.kz, tenge)" or "Russia (robokassa.ru, rubles)".
3. Paste MerchantLogin, "Password #1 (live)" and "Password #2 (live)".
4. Tick "Enable card payments" and press "Save".

Robokassa charges in its own currency: the card payment button appears only for orders in tenge (Kazakhstan account) or in rubles (Russia account).

"Test mode": payments go through Robokassa test passwords, no real money is charged. Do not forget to turn it off before working with buyers.

For a Russian account: "Send a 54-FZ receipt (Robokassa online cash register)", "Taxation system" ("As in the merchant account" or your own) and "VAT". The fiscal receipt includes the items and delivery; the discount is spread across the items, and the receipt total equals the payment amount.

## Receipt recognition {#receipt-ocr}

Available with the "Receipt recognition" module. AI reads every receipt sent to the bot: amount, currency, date, operation number, recipient. The bot checks it against the order, the payment method details and earlier receipts and tells you in the notification and on the order card: "matched", "suspicious" with the reasons (signs of editing, a payment still "processing", a receipt dated before the order) or "repeat" (the same file or operation number was already used). A screenshot with no payment or a failed payment makes the bot ask to send it again. The bank does not confirm the receipt: check that the money arrived in your bank.

"Auto-check receipts" on: it works like this. Off: all receipts come to you unchecked.

"Deliver the order right away if the receipt matches" is off by default: you confirm the order with the button. Turn it on and a matching receipt delivers the files to the buyer by itself; suspicious receipts and repeats still come to you.

Honestly about the limits: if no recognition key is set on the platform yet, the card says so, the switch is unavailable, and all receipts go to manual review until the operator adds it. Above your plan's monthly limit and when the [AI balance](/admin/ai-balance) has run out, you also check receipts yourself. Below in the card is how many receipts were recognized this month and in total.

## Cryptocurrency: NOWPayments {#crypto}

Available with the "Crypto payments (NOWPayments)" module. In the Telegram bot the buyer gets an invoice in cryptocurrency; the order is confirmed automatically after network confirmation.

1. In your NOWPayments account, enter the IPN address from the card.
2. Paste the "API key" and the "IPN secret".
3. Tick "Accept crypto payments" and press "Save".

## Foreign card: Stripe {#stripe}

Available with the "Card payments from abroad (Stripe, PayPal)" module. Buyers from other countries pay by card or PayPal in the Telegram bot and on the website; the order is confirmed automatically.

1. In your Stripe account (Developers → Webhooks), add the address from the card with the events checkout.session.completed and checkout.session.async_payment_succeeded.
2. Paste into the card fields the secret key (starts with sk_) and the webhook signing secret (starts with whsec_) from your Stripe account.
3. Tick "Accept foreign cards and PayPal" and press "Save".

## Russian card and SBP: Prodamus {#prodamus}

Available with the "Prodamus payments (Russia)" module. For a seller with their own Prodamus account: the payment form accepts Russian cards and SBP. The payment button is in the Telegram bot, in Instagram/WhatsApp and on the website; the order is confirmed automatically.

1. In your Prodamus account, copy the payment form address and the secret key, and set the payment notification address to the one in the card.
2. Fill in "Payment form address" and "Secret key".
3. Choose "Checkout currency" and, if needed, "Rate".
4. Tick "Accept Russian cards and SBP" and press "Save".

How the amount is calculated. An order in the checkout currency is paid as is. If prices are in tenge and the checkout is in rubles, set the rate, how many tenge per 1 ruble: the amount in tenge is divided by it and rounded up to a whole ruble, and the buyer sees the amount in rubles. Without a rate, orders in tenge have no Prodamus button. The rate does not update by itself: change it here.

A form with a .kz address counts only in tenge. If it has a rate set, an order in rubles is billed in tenge at your rate (rounded up to a tenge), and the buyer's bank charges rubles from the card at the Prodamus rate. So set the Prodamus rate, not the exchange rate, otherwise more than the ruble price will be charged from the card.

Who sees the button. The checkbox «Show «Russian card» only to buyers from Russia» hides it for orders from other payment countries (for example Kazakhstan, who pay their own way); an order without a country keeps the button. The checkbox «Buyers from Russia: only «Russian card»» removes the bank-details transfer button from orders with payment country Russia when the order has the Prodamus button.

The checkbox «Item name in the payment form» puts the name without punctuation plus «Заказ #N» into the form. Without it the form shows only «Заказ #N»: a *.kz form once rejected a name with punctuation («—», dots) with a signature error, so open one payment link after turning it on.

## Kaspi: ApiPay {#kaspi}

Available with the "Kaspi Pay payments" module. A "Pay with Kaspi" button in the Telegram bot, Instagram and WhatsApp: the buyer pays in the Kaspi app, the money goes to your Kaspi Pay, and the order is confirmed and delivered automatically.

You need your organization in ApiPay with a connected cashier.

1. In your ApiPay account (Settings → API keys), enter the address from the card.
2. Paste into the card fields the API key and the webhook signing secret from your ApiPay account.
3. Tick "Accept Kaspi payments" and press "Save".

"Test mode" is the ApiPay sandbox: links are not real, and test payments count as real ones. Turn it off before working with buyers.

## I send the Kaspi invoice myself {#kaspi-invoice}

For shops that issue the invoice in Kaspi Pay themselves, for example to have each item's NTIN on the fiscal receipt. The owner turns it on.

With this mode on, the bot, Instagram, WhatsApp and the website show no payment details and ask for no receipt on orders in tenge. The buyer gives the number to send the invoice to (the profile number is offered as a button) and, if enabled, the BIN or IIN and name of the sole proprietor or company for a tax invoice. You get a Telegram notification with the number, the BIN, the amount and the item list with quantity, price and NTIN, ready to copy into a Kaspi Pay invoice.

1. Send the invoice in Kaspi Pay to the number from the notification.
2. When the buyer pays, tap "Kaspi invoice paid" under the notification or in the order card: the payment is recorded, the order goes into work and the buyer gets a message.
3. If the invoice is not paid, reject the order and the stock comes back.

These orders are never cancelled automatically and get no reminders with payment details. Other payment methods are not offered in this mode. The NTIN is set in the physical product card.
