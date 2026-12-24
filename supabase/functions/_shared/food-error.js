// Provider error bodies can include request details. Never read or log them.
/** @param {Response} response */
export async function logFoodProviderFailure(response) {
  console.error("Food provider error", response.status);
  try {
    await response.body?.cancel();
  } catch {
    // Stream cleanup must not replace the friendly error or prevent a quota refund.
  }
}
