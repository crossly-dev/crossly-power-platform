/**
 * The curated operation set of the Crossly connector, with the hand-written strings Microsoft's certification
 * reviews (https://learn.microsoft.com/connectors/custom-connectors/certification-submission):
 *
 *   - summary: a phrase of 80 characters or less, sentence case, letters, digits, spaces and parentheses only,
 *     no trailing period. It is the action's name in the designer.
 *   - description: one or more full sentences ending with punctuation. Copilot Studio agents read it to decide
 *     when to call the action, so it says what the action does and when to use it.
 *   - every parameter carries x-ms-summary (its label) and a description (a full sentence).
 *
 * Schemas are NOT written here: build-swagger.mjs derives every parameter type and response schema from the
 * live OpenAPI spec (https://crossly.net/openapi/seller.json), so a field Crossly renames or retypes shows up as
 * a diff on the next build. Only the request bodies the spec leaves open (`data` / `changes` on listings, the
 * stock bodies) are written out here, from Crossly's API reference.
 *
 * `pick` keeps a response readable: the fields a flow or an agent actually uses, not every column.
 */

/** Fields a listing response keeps (list and get). */
const LISTING_FIELDS = [
  'id', 'title', 'description', 'price', 'currency', 'status', 'sku', 'quantity', 'quantityAvailable', 'brand',
  'condition', 'size', 'color', 'tags', 'images', 'firstListedAt', 'soldAt', 'delistedAt', 'createdAt', 'updatedAt',
];
/** Fields of one marketplace copy of a listing. */
const PLATFORM_LISTING_FIELDS = [
  'id', 'platform', 'status', 'listedPrice', 'quantity', 'platformListingId', 'platformListingUrl', 'listedAt',
  'lastCheckedAt', 'errorMessage',
];
const INVENTORY_FIELDS = [
  'id', 'defaultTitle', 'sku', 'status', 'quantity', 'quantityAvailable', 'brand', 'size', 'condition', 'color',
  'tags', 'labels', 'images', 'originalPrice', 'costBasisCents', 'warehouseLocation', 'storageBin', 'reorderPoint',
  'parLevel', 'notes', 'createdAt', 'updatedAt', 'category',
];
const ORDER_FIELDS = [
  'id', 'orderNumber', 'platform', 'platformOrderId', 'status', 'channel', 'salePrice', 'platformFee', 'taxCollected',
  'shippingCharged', 'feeSource', 'sku', 'quantity', 'lineItems', 'listingId', 'inventoryItemId', 'buyerUsername',
  'buyerAddress', 'carrier', 'service', 'trackingNumber', 'shippedAt', 'estimatedDelivery', 'deliveredAt',
  'shipByAt', 'notes', 'isDisputed', 'createdAt', 'updatedAt',
];
/** An order as PATCH returns it: the stored row, without the sale figures GET adds. */
const ORDER_ROW_FIELDS = ORDER_FIELDS.filter(
  (f) => !['salePrice', 'platformFee', 'taxCollected', 'shippingCharged', 'feeSource', 'sku', 'lineItems', 'buyerAddress'].includes(f),
);

/** Listing fields an action may set (the open `data` / `changes` object; https://crossly.net/docs/api-listings). */
const listingFields = (verb) => ({
  title: { type: 'string', summary: 'Title', description: `The listing title ${verb}.` },
  description: { type: 'string', summary: 'Description', description: 'The long description shown to buyers.' },
  price: { type: 'number', summary: 'Price', description: 'The asking price in the store currency, for example 24.99.' },
  quantity: { type: 'integer', summary: 'Quantity', description: 'How many units are for sale.' },
  sku: { type: 'string', summary: 'SKU', description: 'Your stock keeping unit for the item.' },
  brand: { type: 'string', summary: 'Brand', description: 'The brand of the item.' },
  condition: {
    type: 'string',
    summary: 'Condition',
    description: 'The condition of the item, for example new_with_tags, new_without_tags, like_new, good or fair.',
  },
  size: { type: 'string', summary: 'Size', description: 'The size label of the item, for example M or 32x32.' },
  images: {
    type: 'array',
    items: { type: 'string' },
    summary: 'Image URLs',
    description: 'Public HTTPS URLs of the photos, first photo first.',
  },
  tags: { type: 'array', items: { type: 'string' }, summary: 'Tags', description: 'Search tags for the listing.' },
});

const PLATFORMS_FIELD = {
  type: 'array',
  items: { type: 'string' },
  summary: 'Marketplaces',
  description:
    'The marketplaces to publish to, as Crossly platform IDs such as ebay, poshmark, mercari, depop or etsy. Use the list marketplace accounts action to see the connected ones.',
};

const DAYS = { summary: 'Days', description: 'How many calendar days back to report, today included (1 to 365).' };
const TZ = { summary: 'Time zone', description: 'The IANA time zone for day boundaries, for example America/New_York.', visibility: 'advanced' };
const PAGE = { summary: 'Page', description: 'The page of results to return, starting at 1.', visibility: 'advanced' };
const LIMIT = { summary: 'Limit', description: 'The number of results per page, up to 100.', visibility: 'advanced' };
const UPDATED_SINCE = {
  summary: 'Updated since',
  description: 'Only return records created or changed at or after this ISO 8601 time.',
  visibility: 'advanced',
};

/** Actions. `id` is the operationId and never changes once certified (renaming one is a breaking change). */
export const OPERATIONS = [
  // ── Account ─────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'GetAccount',
    method: 'get',
    path: '/v1/me',
    tag: 'Account',
    summary: 'Get account',
    description: 'Returns the Crossly account this connection signs in as, with its plan and the scopes it granted.',
    pick: ['userId', 'email', 'displayName', 'subscriptionTier', 'subscriptionStatus', 'scopes'],
    visibility: 'advanced',
  },
  {
    id: 'ListMarketplaceAccounts',
    method: 'get',
    path: '/v1/accounts',
    tag: 'Account',
    summary: 'List marketplace accounts',
    description:
      'Lists the marketplace accounts connected to Crossly, such as eBay, Poshmark or Mercari, with the status of each connection.',
    list: true,
  },

  // ── Listings ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'ListListings',
    method: 'get',
    path: '/v1/listings',
    tag: 'Listings',
    summary: 'List listings',
    description:
      'Lists your listings, newest first, with the marketplaces each one is live on. Filter by marketplace, status, SKU or tag.',
    params: {
      platform: {
        summary: 'Marketplace',
        description: 'Only return listings on this marketplace, as a Crossly platform ID such as ebay or poshmark.',
      },
      status: { summary: 'Status', description: 'Only return listings with this status, for example active, sold or draft.' },
      sku: { summary: 'SKU', description: 'Only return the listing with this exact SKU.' },
      tag: { summary: 'Tags', description: 'Only return listings that carry any of these tags.', visibility: 'advanced' },
      updatedSince: UPDATED_SINCE,
      page: PAGE,
      limit: LIMIT,
    },
    list: true,
    pick: [...LISTING_FIELDS, 'pricing'],
  },
  {
    id: 'GetListing',
    method: 'get',
    path: '/v1/listings/{id}',
    tag: 'Listings',
    summary: 'Get listing',
    description: 'Returns one listing with every marketplace copy of it and the status of each copy.',
    params: { id: { summary: 'Listing ID', description: 'The ID of the listing.' } },
    pick: [...LISTING_FIELDS, 'platformListings'],
    nestedPick: { platformListings: PLATFORM_LISTING_FIELDS },
  },
  {
    id: 'CreateListing',
    method: 'post',
    path: '/v1/listings',
    tag: 'Listings',
    summary: 'Create listing',
    description:
      'Creates a listing and publishes it to the marketplaces you choose. Publishing runs in the background, so the response lists one job per marketplace.',
    body: {
      required: ['platforms', 'data'],
      fields: {
        platforms: PLATFORMS_FIELD,
        data: {
          type: 'object',
          summary: 'Listing',
          description: 'The listing fields. Fields you leave out are taken from the inventory item.',
          required: ['title', 'price'],
          properties: listingFields('as buyers see it'),
        },
        inventoryItemId: {
          type: 'string',
          summary: 'Inventory item ID',
          description: 'The inventory item this listing sells. A sale then updates its stock.',
        },
        createInventoryItem: {
          type: 'boolean',
          summary: 'Create inventory item',
          description: 'When no inventory item ID is given, also create the inventory item from the listing fields.',
          visibility: 'advanced',
        },
        clientReferenceId: {
          type: 'string',
          summary: 'Reference ID',
          description: 'Your own ID for this listing. Sending the same reference again returns the listing already made.',
          visibility: 'advanced',
        },
      },
    },
    pick: ['listing', 'jobs', 'skipped', 'existing', 'warnings'],
    // The spec types `listing` as { id } only; Crossly returns the listing row, the same row the list action returns.
    nestedFromList: { listing: { path: '/v1/listings', pick: ['id', 'title', 'price', 'status', 'sku', 'quantity', 'createdAt'] } },
  },
  {
    id: 'UpdateListing',
    method: 'patch',
    path: '/v1/listings/{id}',
    tag: 'Listings',
    summary: 'Update listing',
    description:
      'Changes a listing and pushes the change to every marketplace it is live on, or only to the marketplaces you name.',
    params: { id: { summary: 'Listing ID', description: 'The ID of the listing to change.' } },
    body: {
      required: ['changes'],
      fields: {
        changes: {
          type: 'object',
          summary: 'Changes',
          description: 'The fields to change. Fields you leave out stay as they are.',
          properties: listingFields('after the change'),
        },
        platforms: {
          ...PLATFORMS_FIELD,
          summary: 'Marketplaces',
          description: 'Only push the change to these marketplaces. Leave empty to push it everywhere the listing is live.',
          visibility: 'advanced',
        },
      },
    },
    pick: ['jobs', 'warnings'],
  },
  {
    id: 'DelistListing',
    method: 'delete',
    path: '/v1/listings/{id}',
    tag: 'Listings',
    summary: 'Delist listing',
    description:
      'Takes a listing down from every marketplace, or only from the marketplaces you name. The listing stays in Crossly.',
    params: {
      id: { summary: 'Listing ID', description: 'The ID of the listing to delist.' },
      platforms: {
        summary: 'Marketplaces',
        description: 'Comma separated Crossly platform IDs to delist from, for example ebay,mercari. Leave empty for all.',
      },
    },
    pick: ['jobs'],
  },
  {
    id: 'CrosspostListings',
    method: 'post',
    path: '/v1/listings/bulk-crosspost',
    tag: 'Listings',
    summary: 'Crosspost listings',
    description:
      'Publishes existing listings to more marketplaces. Each listing keeps the marketplaces it is already on.',
    body: {
      required: ['listingIds'],
      fields: {
        listingIds: {
          type: 'array',
          items: { type: 'string' },
          summary: 'Listing IDs',
          description: 'The IDs of the listings to crosspost.',
        },
        platforms: PLATFORMS_FIELD,
        skipListed: {
          type: 'boolean',
          summary: 'Skip listed',
          description: 'Skip a marketplace where the listing is already live.',
          visibility: 'advanced',
        },
      },
    },
    pick: ['bulkJobId', 'message', 'refused'],
  },
  {
    id: 'DelistListings',
    method: 'post',
    path: '/v1/listings/bulk-delist',
    tag: 'Listings',
    summary: 'Delist listings',
    description: 'Takes several listings down from every marketplace they are live on. The listings stay in Crossly.',
    body: {
      required: ['listingIds'],
      fields: {
        listingIds: {
          type: 'array',
          items: { type: 'string' },
          summary: 'Listing IDs',
          description: 'The IDs of the listings to delist.',
        },
      },
    },
    pick: ['bulkJobId', 'message'],
  },
  {
    id: 'RelistListings',
    method: 'post',
    path: '/v1/listings/bulk-relist',
    tag: 'Listings',
    summary: 'Relist listings',
    description:
      'Ends and lists again several listings so they show as new on the marketplaces. Use it to refresh stale listings.',
    body: {
      required: ['listingIds'],
      fields: {
        listingIds: {
          type: 'array',
          items: { type: 'string' },
          summary: 'Listing IDs',
          description: 'The IDs of the listings to relist.',
        },
        platforms: {
          ...PLATFORMS_FIELD,
          description: 'Only relist on these marketplaces. Leave empty to relist everywhere the listing is live.',
          visibility: 'advanced',
        },
      },
    },
    pick: ['bulkJobId', 'message'],
  },
  {
    id: 'CheckListingReadiness',
    method: 'get',
    path: '/v1/listings/{id}/readiness',
    tag: 'Listings',
    summary: 'Check listing readiness',
    description:
      'Checks whether a listing has every field each marketplace requires before it can be published, and lists what is missing.',
    params: {
      id: { summary: 'Listing ID', description: 'The ID of the listing to check.' },
      platforms: {
        summary: 'Marketplaces',
        description: 'Comma separated Crossly platform IDs to check, for example ebay,poshmark. Leave empty for all.',
      },
    },
  },
  {
    id: 'ListListingIssues',
    method: 'get',
    path: '/v1/listings/issues',
    tag: 'Listings',
    summary: 'List listing issues',
    description:
      'Lists the listing problems that need attention, most severe first, such as an item that sold but is still live elsewhere or a failed publish.',
    params: {
      type: { summary: 'Issue type', description: 'Only return issues of this type. Use all for every type.' },
      listingId: { summary: 'Listing ID', description: 'Only return the issues of this listing.', visibility: 'advanced' },
      page: PAGE,
      limit: LIMIT,
    },
    list: true,
  },

  // ── Inventory ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'ListInventory',
    method: 'get',
    path: '/v1/inventory',
    tag: 'Inventory',
    summary: 'List inventory items',
    description: 'Lists your inventory items with their stock. Search by text or filter by SKU, status or marketplace.',
    params: {
      search: { summary: 'Search', description: 'Text to search for in the title, SKU and brand.' },
      sku: { summary: 'SKU', description: 'Only return the item with this exact SKU.' },
      status: { summary: 'Status', description: 'Only return items with this status, for example active or sold.' },
      platforms: {
        summary: 'Marketplaces',
        description: 'Comma separated Crossly platform IDs. Only return items live on any of them.',
        visibility: 'advanced',
      },
      updatedSince: UPDATED_SINCE,
      page: PAGE,
      limit: LIMIT,
    },
    list: true,
    pick: INVENTORY_FIELDS,
  },
  {
    id: 'GetInventoryItem',
    method: 'get',
    path: '/v1/inventory/{id}',
    tag: 'Inventory',
    summary: 'Get inventory item',
    description: 'Returns one inventory item with its stock and the marketplace listings that sell it.',
    params: { id: { summary: 'Item ID', description: 'The ID of the inventory item.' } },
    // The spec types this response as { platformListings, category }; Crossly returns the whole item with them.
    baseFromList: '/v1/inventory',
    pick: [...INVENTORY_FIELDS, 'platformListings'],
    nestedPick: { platformListings: PLATFORM_LISTING_FIELDS },
  },
  {
    id: 'CreateInventoryItem',
    method: 'post',
    path: '/v1/inventory',
    tag: 'Inventory',
    summary: 'Create inventory item',
    description: 'Adds an item to your inventory. Create a listing from it to sell it on marketplaces.',
    body: {
      required: ['defaultTitle'],
      fields: {
        defaultTitle: { summary: 'Title', description: 'The title of the item.' },
        sku: { summary: 'SKU', description: 'Your stock keeping unit for the item.' },
        quantity: { summary: 'Quantity', description: 'How many units you have in stock.' },
        brand: { summary: 'Brand', description: 'The brand of the item.' },
        size: { summary: 'Size', description: 'The size label of the item.' },
        condition: { summary: 'Condition', description: 'The condition of the item, for example new_with_tags or good.' },
        costBasisCents: {
          summary: 'Cost in cents',
          description: 'What the item cost you, in cents, used for profit reports.',
          visibility: 'advanced',
        },
        images: { summary: 'Image URLs', description: 'Public HTTPS URLs of the photos, first photo first.' },
        tags: { summary: 'Tags', description: 'Search tags for the item.', visibility: 'advanced' },
        warehouseLocation: {
          summary: 'Location',
          description: 'Where the item is stored, for example a shelf or a room.',
          visibility: 'advanced',
        },
        notes: { summary: 'Notes', description: 'Private notes about the item.', visibility: 'advanced' },
      },
    },
    baseFromList: '/v1/inventory',
    pick: INVENTORY_FIELDS,
  },
  {
    id: 'UpdateInventoryItem',
    method: 'patch',
    path: '/v1/inventory/{id}',
    tag: 'Inventory',
    summary: 'Update inventory item',
    description: 'Changes the fields of an inventory item. Fields you leave out stay as they are.',
    params: { id: { summary: 'Item ID', description: 'The ID of the inventory item to change.' } },
    body: {
      fields: {
        defaultTitle: { summary: 'Title', description: 'The new title of the item.' },
        sku: { summary: 'SKU', description: 'The new stock keeping unit of the item.' },
        brand: { summary: 'Brand', description: 'The brand of the item.' },
        size: { summary: 'Size', description: 'The size label of the item.' },
        condition: { summary: 'Condition', description: 'The condition of the item, for example new_with_tags or good.' },
        costBasisCents: {
          summary: 'Cost in cents',
          description: 'What the item cost you, in cents, used for profit reports.',
          visibility: 'advanced',
        },
        warehouseLocation: { summary: 'Location', description: 'Where the item is stored.', visibility: 'advanced' },
        notes: { summary: 'Notes', description: 'Private notes about the item.', visibility: 'advanced' },
      },
    },
    baseFromList: '/v1/inventory',
    pick: INVENTORY_FIELDS,
  },
  {
    id: 'AdjustStock',
    method: 'post',
    path: '/v1/inventory/{id}/adjust',
    tag: 'Inventory',
    summary: 'Adjust stock',
    description:
      'Changes the stock of one inventory item by an amount, or sets it to a count, and records the reason. Live listings are updated to match.',
    params: { id: { summary: 'Item ID', description: 'The ID of the inventory item.' } },
    body: {
      required: ['reason'],
      fields: {
        reason: {
          summary: 'Reason',
          description: 'Why the stock changed: received, recount, damaged, lost, found, written_off, returned, transfer or correction.',
        },
        delta: { summary: 'Change by', description: 'The amount to add, or a negative amount to remove. Send this or Set to.' },
        setTo: { summary: 'Set to', description: 'The new stock count. Send this or Change by.' },
        note: { summary: 'Note', description: 'A note kept with the stock change.', visibility: 'advanced' },
        syncMarketplaces: {
          summary: 'Update marketplaces',
          description: 'Update the quantity on the live marketplace listings too. The default is yes.',
          visibility: 'advanced',
        },
      },
    },
  },
  {
    id: 'SetStockQuantity',
    method: 'post',
    path: '/v1/inventory/bulk-quantity',
    tag: 'Inventory',
    summary: 'Set stock for items',
    description:
      'Sets, raises or lowers the stock of several inventory items by one value and updates their live listings.',
    body: {
      required: ['ids', 'mode', 'value'],
      fields: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          summary: 'Item IDs',
          description: 'The IDs of the inventory items to change.',
        },
        mode: {
          type: 'string',
          enum: ['set', 'increase', 'decrease'],
          summary: 'Mode',
          description: 'Use set to make the stock equal to the value, increase to add it or decrease to remove it.',
        },
        value: { type: 'integer', minimum: 0, summary: 'Value', description: 'The quantity to set, add or remove.' },
        syncMarketplaces: {
          type: 'boolean',
          summary: 'Update marketplaces',
          description: 'Update the quantity on the live marketplace listings too. The default is yes.',
          visibility: 'advanced',
        },
      },
    },
  },
  {
    id: 'ArchiveInventoryItem',
    method: 'delete',
    path: '/v1/inventory/{id}',
    tag: 'Inventory',
    summary: 'Archive inventory item',
    description: 'Archives an inventory item. Archived items can be restored from Crossly.',
    params: { id: { summary: 'Item ID', description: 'The ID of the inventory item to archive.' } },
  },
  {
    id: 'ListRestockItems',
    method: 'get',
    path: '/v1/inventory/reorder',
    tag: 'Inventory',
    summary: 'List items to restock',
    description:
      'Lists the inventory items at or below their reorder point, most urgent first, with a suggested order quantity.',
    params: { limit: { summary: 'Limit', description: 'The most items to return.', visibility: 'advanced' } },
    list: true,
  },

  // ── Orders ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'ListOrders',
    method: 'get',
    path: '/v1/orders',
    tag: 'Orders',
    summary: 'List orders',
    description:
      'Lists your orders from every marketplace, newest first, with the sale price, fees, SKU and shipping status.',
    params: {
      status: {
        summary: 'Status',
        description: 'Only return orders with this status, for example needs_fulfillment, shipped or delivered.',
      },
      platform: {
        summary: 'Marketplace',
        description: 'Only return orders from this marketplace, as a Crossly platform ID such as ebay.',
      },
      orderNumber: {
        summary: 'Order number',
        description: 'Find an order by the number the buyer quotes, from Crossly or the marketplace.',
        visibility: 'advanced',
      },
      updatedSince: UPDATED_SINCE,
      page: PAGE,
      limit: LIMIT,
    },
    list: true,
    pick: ORDER_FIELDS,
  },
  {
    id: 'GetOrder',
    method: 'get',
    path: '/v1/orders/{id}',
    tag: 'Orders',
    summary: 'Get order',
    description: 'Returns one order with the sale price, fees, line items, buyer address and tracking.',
    params: { id: { summary: 'Order ID', description: 'The ID of the order.' } },
    pick: ORDER_FIELDS,
  },
  {
    id: 'UpdateOrder',
    method: 'patch',
    path: '/v1/orders/{id}',
    tag: 'Orders',
    summary: 'Update order',
    description: 'Changes the status or the private notes of an order.',
    params: { id: { summary: 'Order ID', description: 'The ID of the order to change.' } },
    body: {
      fields: {
        status: { summary: 'Status', description: 'The new status of the order, for example shipped or completed.' },
        notes: { summary: 'Notes', description: 'Private notes about the order.' },
      },
    },
    pick: ORDER_ROW_FIELDS,
  },
  {
    id: 'AddTracking',
    method: 'post',
    path: '/v1/orders/{id}/tracking',
    tag: 'Orders',
    summary: 'Add tracking',
    description:
      'Adds a tracking number to an order, marks it shipped and sends the tracking to the marketplace the order came from.',
    params: { id: { summary: 'Order ID', description: 'The ID of the order that shipped.' } },
    body: {
      required: ['trackingNumber', 'carrier'],
      fields: {
        trackingNumber: { summary: 'Tracking number', description: 'The tracking number from the carrier.' },
        carrier: { summary: 'Carrier', description: 'The carrier, for example usps, ups, fedex or dhl.' },
        labelCost: {
          summary: 'Label cost',
          description: 'What the shipping label cost, in the store currency, used for profit reports.',
          visibility: 'advanced',
        },
      },
    },
  },
  {
    id: 'MessageBuyer',
    method: 'post',
    path: '/v1/orders/{id}/message',
    tag: 'Orders',
    summary: 'Message buyer',
    description: 'Sends a message to the buyer of an order through the marketplace the order came from.',
    params: { id: { summary: 'Order ID', description: 'The ID of the order whose buyer to message.' } },
    body: {
      required: ['body'],
      fields: {
        body: { summary: 'Message', description: 'The text of the message.' },
        subject: { summary: 'Subject', description: 'The subject, on marketplaces that use one.', visibility: 'advanced' },
      },
    },
  },

  // ── Sales and offers ────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'ListSales',
    method: 'get',
    path: '/v1/sales',
    tag: 'Sales',
    summary: 'List sales',
    description: 'Lists the sales Crossly detected on every marketplace, newest first, with the price, fees and profit.',
    params: { page: PAGE, limit: LIMIT },
    list: true,
  },
  {
    id: 'ListOffers',
    method: 'get',
    path: '/v1/offers',
    tag: 'Offers',
    summary: 'List offers',
    description: 'Lists the offers buyers made on your Crossly shop listings, including bundle offers.',
    params: {
      status: { summary: 'Status', description: 'Only return offers with this status, for example pending.' },
      limit: { summary: 'Limit', description: 'The most offers to return, up to 200.', visibility: 'advanced' },
    },
  },
  {
    id: 'RespondToOffer',
    method: 'post',
    path: '/v1/offers/{id}/respond',
    tag: 'Offers',
    summary: 'Respond to offer',
    description: 'Accepts, declines or counters a buyer offer on a Crossly shop listing.',
    params: { id: { summary: 'Offer ID', description: 'The ID of the offer.' } },
    body: {
      required: ['action'],
      fields: {
        action: { summary: 'Response', description: 'Use accept, decline or counter.' },
        counterCents: {
          summary: 'Counter price in cents',
          description: 'The price to counter with, in cents. Required when the response is counter.',
        },
      },
    },
  },

  // ── Analytics ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'GetSalesSummary',
    method: 'get',
    path: '/v1/analytics/summary',
    tag: 'Analytics',
    summary: 'Get sales summary',
    description: 'Returns the headline numbers for the last days: sales, units sold, net sales, fees and net profit.',
    params: { days: DAYS, tz: TZ },
  },
  {
    id: 'GetSalesByMarketplace',
    method: 'get',
    path: '/v1/analytics/by-platform',
    tag: 'Analytics',
    summary: 'Get sales by marketplace',
    description: 'Returns sales, net sales, fees and net profit for each marketplace over the last days.',
    params: { days: DAYS, tz: TZ },
  },
  {
    id: 'GetSalesTimeSeries',
    method: 'get',
    path: '/v1/analytics/timeseries',
    tag: 'Analytics',
    summary: 'Get daily sales',
    description: 'Returns sales and net sales for each calendar day over the last days, including days with no sales.',
    params: { days: DAYS, tz: TZ },
  },
];

/**
 * Webhook triggers. Each is its own path in the definition; script.csx sends the subscription to Crossly's one
 * subscribe endpoint (POST /api/v1/webhooks) with the trigger's event, and returns a Location header so the
 * platform can delete the subscription (DELETE /api/v1/webhooks/{id}) when the flow is turned off or deleted.
 */
export const TRIGGERS = [
  {
    id: 'OnSaleDetected',
    slug: 'sale-detected',
    event: 'sale.detected',
    summary: 'When a sale is detected',
    description:
      'Runs when Crossly detects a new sale on any connected marketplace, with the price, fees and profit of the sale.',
    hint: 'To see it work, sell an item on a connected marketplace or send a test event from Crossly.',
  },
  {
    id: 'OnOrderCreated',
    slug: 'order-created',
    event: 'order.created',
    summary: 'When an order is created',
    description:
      'Runs when a new order is created from a sale, with the SKU, quantity, line items and buyer details to ship it.',
    hint: 'To see it work, sell an item on a connected marketplace or send a test event from Crossly.',
  },
  {
    id: 'OnOfferReceived',
    slug: 'offer-received',
    event: 'offer.received',
    summary: 'When an offer is received',
    description: 'Runs when a buyer makes an offer on one of your listings on any marketplace that reports offers.',
    hint: 'To see it work, have a buyer make an offer on a listing or send a test event from Crossly.',
  },
];
