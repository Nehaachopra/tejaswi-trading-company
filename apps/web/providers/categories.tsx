"use client";

import type { RouterOutputs } from "@repo/trpc/client";

import { trpc } from "~/trpc/client";

export type Category = RouterOutputs["inventory"]["category"]["list"][number];
export type SubCategory = Category["subCategories"][number];

// the categories with their sub-categories: active only, or with the inactive ones
export function useCategories(includeInactive: boolean, enabled = true) {
  const q = trpc.inventory.category.list.useQuery({ includeInactive }, { enabled });
  return { categories: q.data, loading: q.isPending, loadFailed: q.isError };
}

// a category's saves: add, rename, make active or inactive, delete
export function useCategoryActions() {
  return {
    create: trpc.inventory.category.create.useMutation(),
    rename: trpc.inventory.category.rename.useMutation(),
    setActive: trpc.inventory.category.setActive.useMutation(),
    remove: trpc.inventory.category.delete.useMutation(),
  };
}

// a sub-category's saves: the same four
export function useSubCategoryActions() {
  return {
    create: trpc.inventory.subCategory.create.useMutation(),
    rename: trpc.inventory.subCategory.rename.useMutation(),
    setActive: trpc.inventory.subCategory.setActive.useMutation(),
    remove: trpc.inventory.subCategory.delete.useMutation(),
  };
}

// both lists the page may hold: active only, and with the inactive ones
const VIEWS = [{ includeInactive: false }, { includeInactive: true }] as const;

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

// changes to categories and sub-categories show on the page at once; the server is far away,
// so the page doesn't wait for a fresh list. `patch` rewrites every cached list and returns an undo;
// `sync` refetches in the background so the page ends up exactly as the server has it
export function useCategoryCache() {
  const utils = trpc.useUtils();
  const list = utils.inventory.category.list;

  function patch(change: (categories: Category[], includeInactive: boolean) => Category[]) {
    void list.cancel();
    const before = VIEWS.map((view) => list.getData(view));
    VIEWS.forEach((view, i) => {
      const data = before[i];
      if (data) list.setData(view, change(data, view.includeInactive).sort(byName));
    });
    return () => VIEWS.forEach((view, i) => list.setData(view, before[i]));
  }

  const sync = () => void list.invalidate();

  // one category changed in place (name, active), dropped from the active-only list when it goes inactive
  const updateCategory = (id: string, fields: Partial<Category>) =>
    patch((all, includeInactive) =>
      all.map((c) => (c.id === id ? { ...c, ...fields } : c)).filter((c) => includeInactive || c.isActive),
    );

  // one sub-category changed in place, inside its category
  const updateSub = (categoryId: string, id: string, fields: Partial<SubCategory>) =>
    patch((all, includeInactive) =>
      all.map((c) =>
        c.id !== categoryId
          ? c
          : {
              ...c,
              subCategories: c.subCategories
                .map((s) => (s.id === id ? { ...s, ...fields } : s))
                .filter((s) => includeInactive || s.isActive)
                .sort(byName),
            },
      ),
    );

  return {
    patch,
    sync,
    // every category, inactive ones too, read from the server now (to find a same-named inactive one)
    fetchAll: () => list.fetch({ includeInactive: true }),
    // the lists are read again, and waited for
    refresh: () => list.invalidate(),
    updateCategory,
    updateSub,
    addCategory: (category: Category) => patch((all) => [...all.filter((c) => c.id !== category.id), category]),
    removeCategory: (id: string) => patch((all) => all.filter((c) => c.id !== id)),
    addSub: (sub: SubCategory) =>
      patch((all) =>
        all.map((c) =>
          c.id === sub.categoryId ? { ...c, subCategories: [...c.subCategories.filter((s) => s.id !== sub.id), sub].sort(byName) } : c,
        ),
      ),
    removeSub: (categoryId: string, id: string) =>
      patch((all) => all.map((c) => (c.id === categoryId ? { ...c, subCategories: c.subCategories.filter((s) => s.id !== id) } : c))),
  };
}

// a category or sub-category typed in a product form but not saved yet: picked as "new:<name>", made only when the
// product is saved, so a form left unsaved leaves no empty one behind
const NEW = "new:";
export const newNameId = (name: string) => `${NEW}${name}`;
export const isNewName = (id: string) => id.startsWith(NEW);
export const newName = (id: string) => id.slice(NEW.length);

// just before a product is saved: makes the new category and/or sub-category picked (a name an inactive one has
// switches that one back on), and gives back their real ids, with `undo` to remove what it made should the product's
// save then fail (removing a category takes its empty sub-categories)
export function useNewCategories() {
  const cache = useCategoryCache();
  const category = useCategoryActions();
  const sub = useSubCategoryActions();
  return async function resolve(categoryId: string, subCategoryId: string) {
    const madeCategory = isNewName(categoryId)
      ? (await category.create.mutateAsync({ name: newName(categoryId) })).id
      : null;
    const realCategory = madeCategory ?? categoryId;
    const madeSub = isNewName(subCategoryId)
      ? (await sub.create.mutateAsync({ categoryId: realCategory, name: newName(subCategoryId) })).id
      : null;
    if (madeCategory || madeSub) void cache.refresh();
    return {
      categoryId: realCategory,
      subCategoryId: madeSub ?? subCategoryId,
      undo: async () => {
        if (madeCategory) await category.remove.mutateAsync({ id: madeCategory }).catch(() => undefined);
        else if (madeSub) await sub.remove.mutateAsync({ id: madeSub }).catch(() => undefined);
        void cache.refresh();
      },
    };
  };
}
