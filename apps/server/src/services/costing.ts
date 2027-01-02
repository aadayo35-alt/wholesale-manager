/**
 * Unit conversion and weighted average cost.
 *
 * The stock of a product is always kept in pieces, so a carton of 24 fiz
 * drinks is 24 pieces in the stock. The shopkeeper however writes "2" and
 * picks "CARTON", so the quantity has to be converted before it touches the
 * stock or the money.
 *
 * The cost of a product is a moving average: every purchase changes the
 * price of the goods that are in the stock. The average tells what one piece
 * really cost, which is what the profit is calculated from.
 */

/**
 * The number of pieces a quantity stands for.
 *
 * A quantity entered in a pack unit is multiplied by the pack size, a
 * quantity in pieces is taken as it is.
 */
export function piecesOf(
  quantity: number,
  unitLabel: string,
  packSize: number,
  packUnit: string | null,
): number {
  if (packSize <= 1 || !packUnit) return quantity;
  if (unitLabel !== packUnit) return quantity;
  return quantity * packSize;
}

/**
 * The new weighted average cost after stock came in.
 *
 * The old stock keeps its old cost and the new stock brings its own cost, so
 * the average of both is the new cost of one piece.
 */
export function weightedAverageCost(
  currentStock: number,
  currentAvgCost: number,
  incomingPieces: number,
  incomingCostPerPiece: number,
): number {
  const newStock = currentStock + incomingPieces;
  if (newStock <= 0) return 0;

  const totalCost = currentStock * currentAvgCost + incomingPieces * incomingCostPerPiece;
  return roundCost(totalCost / newStock);
}

/**
 * The new weighted average cost after stock went out.
 *
 * The goods that leave the stock are taken out at the current average cost,
 * so the average of the remaining stock stays the same. It only changes when
 * the whole stock is gone.
 */
export function averageCostAfterRemoval(
  currentStock: number,
  currentAvgCost: number,
  removedPieces: number,
): number {
  const newStock = currentStock - removedPieces;
  if (newStock <= 0) return 0;
  return roundCost(currentAvgCost);
}

/**
 * The new weighted average cost after stock went out with a known value.
 *
 * When goods leave the stock that was bought at a certain price, that value
 * leaves the stock with them, so the average of what stays is the new average
 * cost. This is used when a purchase is cancelled or returned, because those
 * goods were bought at that price.
 */
export function averageCostAfterRemovingValue(
  currentStock: number,
  currentAvgCost: number,
  removedPieces: number,
  removedValue: number,
): number {
  const newStock = currentStock - removedPieces;
  if (newStock <= 0) return 0;
  const totalValue = currentStock * currentAvgCost - removedValue;
  if (totalValue <= 0) return 0;
  return roundCost(totalValue / newStock);
}

/**
 * The new weighted average cost after stock came back with a known value.
 *
 * The goods that come back were sold at a certain price, so that price joins
 * the value of the stock and the average is worked out again.
 */
export function averageCostAfterAddingValue(
  currentStock: number,
  currentAvgCost: number,
  addedPieces: number,
  addedValue: number,
): number {
  const newStock = currentStock + addedPieces;
  if (newStock <= 0) return 0;
  const totalValue = currentStock * currentAvgCost + addedValue;
  return roundCost(totalValue / newStock);
}

/** The average cost is kept with four decimals, like the database field. */
export function roundCost(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * What one piece of a stock adjustment is worth.
 *
 * Goods that are added are worth what they cost: the owner can say the cost
 * himself, and when he does not, they are worth what they would cost to buy
 * now. Goods that go out and a recount are worth what the stock was worth,
 * because the recount only says how many pieces are there, not what they
 * cost. The live posting and the backfill use this same rule, so both books
 * always say the same thing.
 */
export function adjustmentCostPerPiece(input: {
  type: string;
  unitCost?: number | null;
  avgCost?: number | null;
  purchasePrice?: number | null;
}): number {
  if (input.type === 'ADD') {
    const recorded = Number(input.unitCost ?? 0);
    if (recorded > 0) return recorded;
    return Number(input.purchasePrice ?? 0);
  }

  return Number(input.avgCost ?? 0);
}
