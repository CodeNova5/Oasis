export function localDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function calendarWindow(mode, preset, selectedDate, now = new Date()) {
  const today = localDateString(now);
  if (mode === 'current' || preset === 'today') {
    return { from: today, to: today };
  }

  if (preset === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysSinceMonday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - daysSinceMonday);
    return { from: localDateString(start), to: today };
  }

  if (preset === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: localDateString(start), to: today };
  }

  const date = /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ? selectedDate : today;
  return { from: date, to: date };
}

export function filterAndSortApplications(applications, query, status) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return applications
    .filter((application) => {
      const matchesQuery = !normalizedQuery || [
        application.name,
        application.executable,
      ].some((value) => String(value || '').toLocaleLowerCase().includes(normalizedQuery));
      return matchesQuery && (status === 'all' || application.status === status);
    })
    .sort((left, right) => {
      const leftTotal = Number(left.downloadedBytes || 0) + Number(left.uploadedBytes || 0);
      const rightTotal = Number(right.downloadedBytes || 0) + Number(right.uploadedBytes || 0);
      return rightTotal - leftTotal
        || String(left.name).localeCompare(String(right.name))
        || String(left.executable).localeCompare(String(right.executable));
    });
}