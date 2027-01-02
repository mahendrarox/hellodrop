import {test} from "node:test";
import assert from "node:assert/strict";
import {isDraft,empty} from "../../lib/drops/setup";
import {perPerson,storyInput,vagueContents} from "../../lib/drops/story";

test("[#571 RD-01] D-14 T-104 old draft stays byte identical and Story accepts 300 code points",()=>{
  const before=JSON.stringify(empty);
  assert.ok(isDraft(empty));
  assert.equal(JSON.stringify(empty),before);
  assert.equal(Object.hasOwn(empty,"story"),false);
  for(const story of ["","పులావ్\nबिरयानी","🍛".repeat(300)])assert.ok(isDraft({...empty,story}));
  for(const story of ["a".repeat(301),null,42,"a\0b"])assert.ok(!isDraft({...empty,story}));
});
test("[#571 RD-02] D-14 T-104 vague contents remain saveable",()=>{
  for(const contents of ["Tray\nDessert","Chef’s special","Biryani, dessert","Desserts","Chef's Special appetizer"]){
    assert.ok(vagueContents(contents));
    assert.ok(isDraft({...empty,contents}));
  }
  assert.ok(!vagueContents("Goat fry biryani, full tray"));
});
test("[#571 RD-03] FL-2 D-14 T-104 one pack estimate rounds up",()=>{
  assert.equal(perPerson(7700,6),13);
  assert.equal(perPerson(3500,4),9);
  assert.equal(perPerson(3200,2),16);
  for(const n of [0,1,NaN,2.5])assert.equal(perPerson(3500,n),undefined);
});

test("[#571 RD-01] D-14 T-104 pasted controls cannot poison later draft saves",()=>{
  const story=storyInput("ఒకటి\v\n\tदो\0🍛\u007f");
  assert.equal(story,"ఒకటి\n\tदो🍛");
  assert.ok(isDraft({...empty,story,name:"Updated"}));
  assert.equal(storyInput("\v"+"🍛".repeat(301)),"🍛".repeat(300));
  assert.ok(!vagueContents("Goat biryani, mango dessert"));
});
