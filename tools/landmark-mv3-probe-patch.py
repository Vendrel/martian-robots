#!/usr/bin/env python3
"""Research-only patch for the exact @banou/opencv-wasm 0.0.6 JS glue.

Usage: python3 tools/landmark-mv3-probe-patch.py INPUT.mjs OUTPUT.mjs
Not a release build: this emulates only synchronous Embind invokers and does
not replace the other dynamic emval path. Do not ship it as a runtime backend.
"""
import hashlib
import pathlib
import sys

if len(sys.argv) != 3: raise SystemExit(__doc__)
source = pathlib.Path(sys.argv[1]).read_bytes()
expected = '554e28094f48df0a27c155e34452d137d884753b4b3195ee52f81bea3445155b'
actual = hashlib.sha256(source).hexdigest()
# Do not patch a different generated runtime silently.
if actual != expected: raise SystemExit(f'unsupported-input-sha256: {actual}')
s = source.decode('utf-8'); a = s.index('function craftInvokerFunction('); b = s.index('var heap32VectorToArray=', a)
replacement = '''function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc,isAsync){
  if(isAsync)throw Error("unsupported-async-embind");
  const method=argTypes[1]!==null&&classType!==null,stack=usesDestructorStack(argTypes),returns=argTypes[0].name!=="void";
  return createNamedFunction(humanName,function(...args){
    const destructors=stack?[]:null,wired=[cppTargetFunc];
    if(method)wired.push(argTypes[1].toWireType(destructors,this));
    for(let i=2;i<argTypes.length;i++)wired.push(argTypes[i].toWireType(destructors,args[i-2]));
    const rv=cppInvokerFunc(...wired);
    if(stack)runDestructors(destructors);else for(let i=method?1:2;i<argTypes.length;i++){const fn=argTypes[i].destructorFunction;if(fn!==null)fn(wired[method?i:i-1]);}
    return returns?argTypes[0].fromWireType(rv):undefined;
  });
}'''
pathlib.Path(sys.argv[2]).write_text(s[:a]+replacement+s[b:])
