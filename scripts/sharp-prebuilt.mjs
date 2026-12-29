export const sharpPrebuilt={
  name:"sharp-prebuilt",
  transform(code,id) {
    // Rolldown can pass native Windows paths.
    if(!id.replaceAll("\\","/").endsWith("/sharp/dist/sharp.cjs")) return;
    return code.replace(/require\(`\.\.\/src\/build\/Release\/[^`]+`\)/g,"undefined");
  }
};
