export type PaginationItem =
  | { type: "page"; page: number }
  | { type: "ellipsis"; firstHiddenPage: number; lastHiddenPage: number };

export function getPaginationItems(currentPage: number, lastPage: number): PaginationItem[] {
  const current = Math.max(1, Math.min(lastPage, currentPage));
  const last = Math.max(1, lastPage);
  const items: PaginationItem[] = [];
  const addPage = (page: number) => items.push({ type: "page", page });
  const addEllipsis = (firstHiddenPage: number, lastHiddenPage: number) => {
    if (firstHiddenPage <= lastHiddenPage) {
      items.push({ type: "ellipsis", firstHiddenPage, lastHiddenPage });
    }
  };

  if (last <= 12) {
    for (let page = 1; page <= last; page += 1) addPage(page);
  } else if (current <= 7) {
    for (let page = 1; page <= 10; page += 1) addPage(page);
    addEllipsis(11, last - 2);
    addPage(last - 1);
    addPage(last);
  } else if (current >= last - 6) {
    addPage(1);
    addPage(2);
    addEllipsis(3, last - 10);
    for (let page = last - 9; page <= last; page += 1) addPage(page);
  } else {
    addPage(1);
    addPage(2);
    const middleStart = current - 3;
    const middleEnd = current + 3;
    addEllipsis(3, middleStart - 1);
    for (let page = middleStart; page <= middleEnd; page += 1) addPage(page);
    addEllipsis(middleEnd + 1, last - 2);
    addPage(last - 1);
    addPage(last);
  }

  return items;
}
