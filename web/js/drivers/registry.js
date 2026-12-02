/**
 * Driver registry.
 *
 * To support a new watch, create a driver module in this directory
 * (see onmove700.js for the interface) and add it to the import list below.
 */

import { onmove700 } from "./onmove700.js";

const drivers = [onmove700];

/** USB filters for the WebSerial port picker (union of all drivers). */
export function allFilters() {
  return drivers.flatMap((d) => d.filters);
}

/** Find the matching driver for a connected port. */
export function findDriver(port) {
  const info = port.getInfo();
  return drivers.find((d) =>
    d.filters.some(
      (f) =>
        f.usbVendorId === info.usbVendorId &&
        f.usbProductId === info.usbProductId
    )
  );
}

/** All registered driver names (for UI). */
export function driverNames() {
  return drivers.map((d) => ({ id: d.id, name: d.name }));
}
