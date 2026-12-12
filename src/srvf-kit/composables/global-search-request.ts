type SearchResponse<Item> = {
  code: number;
  data: { items: Item[] } | null;
};

type SearchFailure = {
  response?: { status?: number; data?: { code?: number } };
};

function accessDenied(code?: number): boolean {
  return code === 30100 || code === 40300;
}

export async function loadSearchGroup<Item, Group>(
  request: () => Promise<SearchResponse<Item>>,
  mapItems: (items: Item[]) => Group
): Promise<Group | null | "failed"> {
  try {
    const { code, data } = await request();
    if (accessDenied(code)) return null;
    if (code !== 0 || !Array.isArray(data?.items)) return "failed";
    return data.items.length ? mapItems(data.items) : null;
  } catch (error) {
    const response = (error as SearchFailure | null)?.response;
    return response?.status === 403 || accessDenied(response?.data?.code)
      ? null
      : "failed";
  }
}
