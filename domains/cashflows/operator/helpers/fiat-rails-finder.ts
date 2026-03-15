/**
 * findCustomerId
 *
 * HOW IT WORKS:
 * Extracts the associated Bridge customer ID from a parsed event object
 * based on the context provided by the event category.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * Bridge's webhook payloads are polymorphic. The location of the customer ID within the
 * `event_object` changes depending on the `event_category`. This helper centralizes the
 * extraction logic to ensure safe and predictable access across different event types
 * without scattering brittle logic throughout consumer classes.
 *
 * @param eventCategory - The `event_category` field from the webhook payload (e.g., 'customer', 'transfer').
 * @param eventObject - The parsed JSON payload of the `event_object`.
 * @returns The extracted customer ID string, or null if it cannot be found.
 */
export function findCustomerId(eventCategory: string, eventObject: Record<string, unknown>): string | null {
  if (!eventCategory || !eventObject || typeof eventObject !== 'object') {
    return null;
  }

  // HOW: Determine the extraction path based on the event category.
  switch (eventCategory) {
    case 'customer':
      // WHY: For customer events, the event object IS the customer, so its ID is the customer ID.
      return typeof eventObject.id === 'string' ? eventObject.id : null;

    case 'transfer':
      // WHY: Transfer events relate to a customer via the 'on_behalf_of' field.
      return typeof eventObject.on_behalf_of === 'string' ? eventObject.on_behalf_of : null;

    case 'virtual_account.activity':
      // WHY: Virtual account activities explicitly define 'customer_id'.
      return typeof eventObject.customer_id === 'string' ? eventObject.customer_id : null;

    default:
      // WHY: For unknown or unhandled categories, we cannot safely assume a location.
      return null;
  }
}
