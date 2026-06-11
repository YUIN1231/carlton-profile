// Shared category-group classifier, mirrors the copy in dashboard/index.html
// (kept separate there since that script isn't an ES module).
export function categoryGroup(category) {
  const c = (category ?? '').toLowerCase();
  if (/restaurant|cafe|coffee|bakery|bar|pub|pastry|cake|dessert|ice cream|food/.test(c)) return 'Food & Drink';
  if (/grocery|supermarket|convenience|book store|pharmacy|medical supply|wine store|liquor|florist/.test(c)) return 'Shopping';
  if (/salon|hairdresser|barber|gym|sports complex|trainer|pilates|beauty|waxing|nail|yoga/.test(c)) return 'Health & Beauty';
  if (/museum|park|playground|tourist|exhibit|cultural|art school|night club|live music/.test(c)) return 'Culture & Recreation';
  if (/real estate|property management/.test(c)) return 'Real Estate';
  return 'Other';
}
