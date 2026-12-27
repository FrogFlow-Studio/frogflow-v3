# Your own bot will not launch or replies wrongly

keywords: own bot will not launch, bot silent, not filled in, old texts, changes not visible, channel
group: trouble
order: 60

It is usually one of these.

## It cannot be launched {#launch}

In [your own bot](/admin/builder) open the “Launch and versions” tab: it lists what is in the way, with a button that takes you there. Usually places in brackets ‹like this› are empty or no Telegram bot is connected in [settings](/admin/settings).

## Clients see old texts {#old}

Changes are saved to a draft. For clients to see them, press “Launch” again.

## The bot is silent {#silent}

1. Send /start to the bot from your own phone.
2. Check in [settings](/admin/settings) that the token is accepted. If you issued a new one in @BotFather, the old one stopped working: paste the new one.
3. Open the person’s card on the “Customers” tab: if the chat was handed to a human, the bot waits until you give it back.

## A channel or a draw for subscribers does not work {#channel}

The bot sees subscribers and lets people into a channel only if it is an administrator of that channel. Add it and try again.

## Messages about requests do not arrive {#notes}

They go to the people listed in [settings](/admin/settings) under the Telegram ID for order notifications. Each of them must have sent /start to the bot at least once.

Did not help? Write to [support](/admin/support) and tell us at which step the bot goes wrong.
