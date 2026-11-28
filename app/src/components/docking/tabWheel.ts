export function scrollOverflowingTabs(bar: HTMLElement, event: WheelEvent) {
  if (bar.scrollWidth <= bar.clientWidth || event.deltaY === 0) return;
  bar.scrollLeft += event.deltaY;
  event.preventDefault();
}

export function attachTabWheelScroll(bar: HTMLElement) {
  const handleWheel = (event: WheelEvent) => scrollOverflowingTabs(bar, event);
  bar.addEventListener('wheel', handleWheel, { passive: false });
  return () => bar.removeEventListener('wheel', handleWheel);
}
