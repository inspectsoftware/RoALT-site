{
  const today = new Date();
  const isDecember = today.getMonth() === 11;
  const isFirstWeekOfJanuary = today.getMonth() === 0 && today.getDate() <= 7;

  if (isDecember || isFirstWeekOfJanuary) {
    document.documentElement.classList.add('winter');
    document.querySelectorAll('link[rel="icon"]').forEach((icon) => {
      icon.href = icon.getAttribute('href').replace('/assets/', '/assets/winter/');
    });
  }
}
