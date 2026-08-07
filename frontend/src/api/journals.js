async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
    ...options,
  });

  if (!response.ok) {
    const body = await response.json().catch(function () {
      return {};
    });
    throw new Error(body.error ?? "La requête des journaux a échoué.");
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

export async function loadJournals() {
  const response = await request("/api/journals");
  return response.journals ?? [];
}

export async function createJournal(journal) {
  const response = await request("/api/journals", {
    method: "POST",
    body: JSON.stringify(journal),
  });
  return response.journal;
}

export async function updateJournal(id, journal) {
  const response = await request(`/api/journals/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(journal),
  });
  return response.journal;
}

export function deleteJournal(id) {
  return request(`/api/journals/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function importJournals(journals) {
  return request("/api/journals/import", {
    method: "POST",
    body: JSON.stringify({ journals }),
  });
}
