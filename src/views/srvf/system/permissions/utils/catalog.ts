import { http } from "@/utils/http";

type CatalogLabel = {
  code: string;
  displayName: string;
  businessDescription: string;
};

type CatalogResponse = {
  code: number;
  data: {
    sections: { groups: { items: CatalogLabel[] }[] }[];
  };
};

/** 官方目录只提供显示文案；列表、状态及编辑资格不从目录推导。 */
export async function getPermissionCatalogLabels() {
  const result = await http.request<CatalogResponse>(
    "get",
    "/api/system/v1/permissions/catalog"
  );
  if (result.code !== 0) throw new Error("加载权限目录失败");

  return new Map(
    result.data.sections.flatMap(section =>
      section.groups.flatMap(group =>
        group.items.map(item => [item.code, item] as const)
      )
    )
  );
}
