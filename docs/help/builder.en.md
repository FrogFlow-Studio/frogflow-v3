# Your own bot: build and launch

keywords: own bot, builder, build a bot, step, button, question, test, launch, versions, draft, template, ready bot
group: guide
order: 25
pages: /admin/builder

The [Your own bot](/admin/builder) section lets you build a Telegram bot for your business without a developer: bookings, requests, tickets, a survey, a shop or something of your own.

## Your first bot {#first}

1. Open [Your own bot](/admin/builder) and press “Build it myself”. If an example is easier, pick a ready bot below and change anything in it.
2. Press “Add a step” and choose what the bot does: asks a question, shows cards, books a time, takes a payment. The button in the greeting appears by itself.
3. Fill in the places in brackets ‹like this›: address, payment details, prices. The bot cannot launch while they are empty.
4. Walk the client’s path in the “Try it” phone next to the flow. It is not a real chat, nothing is sent to anyone.
5. Connect a Telegram bot: create it in @BotFather, copy the token and paste it in [settings](/admin/settings).
6. Open the “Launch and versions” tab and press “Launch”.

## Buttons and messages {#buttons}

Choose a step on the left and press the text or a button. You can change a button’s label, colour, place in the row and what it does: go to a step, open a link, copy text, go back. A message can carry a photo, video or file and the client’s answer, such as their name.

## Tables {#tables}

The “Data” tab holds two kinds of tables. Tables you keep are services, products, events: the bot shows their rows to clients. The bot’s own tables are filled by the bot: requests, bookings, orders.

## Changes after launch {#versions}

Changes are saved by themselves, but clients see them only after the next launch. Every launch becomes a new version. If something goes wrong, open “Launch and versions” and press “Restore” next to an earlier version.

## Testing in real Telegram {#test}

The “Launch and versions” tab has a test link: it opens the draft in your own Telegram while clients keep seeing the previous bot. To leave the test, send /exit.

## How much fits {#limits}

One bot holds up to 300 steps and 30 tables, and a table you keep holds up to 500 rows. Clients, requests and orders have no limit. The space used is shown on the “Launch and versions” tab.

## Help from AI {#ai}

AI can build a bot from a description, edit it in words and translate the texts. It is closed during the free week and opens with a subscription, and its replies are paid from your [AI balance](/admin/ai-balance). You can build by hand without it.
