# Crossly

Crossly is a crosslisting platform for resellers. A seller keeps one inventory and lists it on eBay, Poshmark, Mercari, Depop, Etsy, Grailed, Vinted, Facebook Marketplace, Shopify and more; when an item sells on one marketplace, Crossly detects the sale and delists it everywhere else.

With this connector, flows and agents can create and crosspost listings, keep stock in sync across marketplaces, add tracking to orders, answer offers and read sales reports. Three triggers start a flow the moment a sale is detected, an order is created or an offer is received.

## Publisher: Crossly

## Prerequisites

- A Crossly account ([crossly.net](https://crossly.net)) with at least one marketplace connected.
- A plan that includes premium connectors.

## Obtaining credentials

The connector signs in with OAuth 2.0. When you create a connection, sign in with your Crossly account and approve the access the connector asks for. There is no key to copy. To disconnect, delete the connection or revoke **Crossly for Microsoft Power Platform** in Crossly under Settings > API & developers > Connected apps.

## Getting started

1. Create a flow with the **When an order is created** trigger.
2. Add **Get order** with the trigger's order ID to read the buyer address once the marketplace sends it.
3. After you ship, add **Add tracking** with the order ID, the tracking number and the carrier. Crossly marks the order shipped and sends the tracking to the marketplace.

More ideas:

- Post every sale to a team channel with **When a sale is detected**.
- Set stock from a spreadsheet with **Set stock for items**.
- Give an agent **Get sales summary** and **List orders** so it can answer "how did this week go" and "what still needs to ship".

## Known issues and limitations

- **List offers** and **Respond to offer** cover offers on Crossly shop listings. **When an offer is received** fires for every marketplace that reports offers; an offer on another marketplace is answered there or in the Crossly inbox.
- Listing, delisting, crossposting and relisting run in the background. The action returns the jobs it started; read the outcome with **Get listing** a minute later.
- Prices of listings and orders are dollars in the store currency; fields that end in `Cents` are whole cents.
- Deleting the connection, or revoking the app in Crossly, ends the connection's triggers.
- Crossly limits how long one sign-in lasts (90 days). When a connection stops working after that, fix the connection and sign in again.

## Support

Email support@crossly.net or visit [crossly.net/support](https://crossly.net/support). The API reference is at [crossly.net/docs](https://crossly.net/docs).
