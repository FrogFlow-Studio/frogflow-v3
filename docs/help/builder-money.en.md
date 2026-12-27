# Your own bot: payments, bookings and tickets

keywords: own bot payment, transfer, money received, ticket, qr, booking, seats, stars, refund
group: guide
order: 26

Payments and bookings in [your own bot](/admin/builder) are built from ready steps. Add them with “Add a step”, in the “Bookings and sales” group.

## Payment by transfer {#transfer}

1. Add the “Payment by transfer” step and write where to send the money and how much.
2. The client sends the money and presses the button saying so. They can send the receipt as a photo or a file.
3. You get a Telegram message with one button for money received and one for not received. Check your bank and press the right one.
4. Once you confirm the money, the bot carries on by itself: issues the ticket, keeps the seat or opens the channel.

The bot does not check receipts: the decision is always yours. Messages go to the people listed in [settings](/admin/settings) under the Telegram ID for order notifications.

## Card and Stars {#card}

“Card payment” works through the payment provider you connected in [settings](/admin/settings). “Payment in Stars” suits digital goods: courses, channel access, files. By Telegram’s rules digital goods inside a bot are sold only for Stars.

## Booking a time {#booking}

The “Booking a time” step shows the client free days and hours. A second client cannot choose a time that is taken. Working days, breaks, days off and duration are set in the step. “Booking with a specialist” first asks who it is with.

## Tickets {#tickets}

“QR ticket” gives the client a picture with a code. At the door send /scan to the bot from a shop administrator’s Telegram: the scanner opens. The same ticket will not pass twice.

## Refunds {#refund}

Refunds are marked on the “Data” tab, in the row of the order or ticket. The bot returns Stars by itself; a transfer you return in your bank and mark here.
