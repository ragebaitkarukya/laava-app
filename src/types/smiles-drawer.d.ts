/** Minimal typing for the parts of smiles-drawer used by the chemistry layout. */
declare module 'smiles-drawer' {
  const SmilesDrawer: {
    parse(smiles: string, onSuccess: (tree: unknown) => void, onError: (err: unknown) => void): void;
    SvgDrawer: new (options: object) => { preprocessor: any };
  };
  export default SmilesDrawer;
}
