const fs=require("fs"),path=require("path"),cp=require("child_process");
const root=path.resolve(__dirname,".."),out=path.join(root,"www");
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
for(const f of ["index.html","manifest.webmanifest","sw.js"])fs.copyFileSync(path.join(root,f),path.join(out,f));
cp.execFileSync(process.execPath,[path.join(root,"node_modules/esbuild/bin/esbuild"),path.join(root,"native.js"),"--bundle","--format=esm","--target=es2020","--outfile="+path.join(out,"native.js")],{stdio:"inherit"});
console.log("Web assets prepared.");
