export function nextFocusIndex(current, key, count, columns) {
  let next = current;
  if (key === "ArrowRight") next = current + 1;
  else if (key === "ArrowLeft") next = current - 1;
  else if (key === "ArrowDown") next = current + columns;
  else if (key === "ArrowUp") next = current - columns;

  // A shorter final row still has a destination for Down.
  if (key === "ArrowDown" && next >= count &&
      Math.floor(current / columns) < Math.floor((count - 1) / columns)) return count - 1;
  if (next < 0 || next >= count) return current;
  // Prevent ArrowLeft/Right from jumping across rows.
  if ((key === "ArrowLeft" || key === "ArrowRight") &&
      Math.floor(next / columns) !== Math.floor(current / columns)) {
    return current;
  }
  return next;
}
