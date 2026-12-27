from pathlib import Path
import json,copy
from jsonschema import Draft202012Validator
root=Path(__file__).resolve().parent
def read(name):
    return json.loads((root/name).read_text(encoding="utf-8"))
msg=read("response.json")
contract=read("response.schema.json")
registry=read("references.json")
Draft202012Validator.check_schema(contract)
validator=Draft202012Validator(contract)
validator.validate(msg)
assert len({b["id"] for b in msg["blocks"]})==len(msg["blocks"])
events=[json.loads(line) for line in (root/"stream.ndjson").read_text(encoding="utf-8").splitlines()]
assert len(events)==18 and events[0]["type"]=="start" and events[-1]["type"]=="done"
blocks=[]
for i,event in enumerate(events):
    assert (event["seq"],event["runId"],event["messageId"],event["version"])==(i,"demo-run-01",msg["id"],1)
    t=event["type"]
    if t=="text.start":
        blocks.append({"type":"markdown","id":event["blockId"],"text":""})
    elif t=="text.delta":
        assert event["blockId"]==blocks[-1]["id"]
        blocks[-1]["text"]+=event["delta"]
    elif t=="block":
        blocks.append(event["block"])
    else:
        assert t in ("text.end","start","done","status")
assert msg==dict(version=1,id=events[0]["messageId"],role="assistant",blocks=blocks)
choice=next(b for b in blocks if b["type"]=="choice")
assert choice["initial"] in [o["id"] for o in choice["options"]]
for option in choice["options"]:
    subset={b["type"]:b for b in blocks if "when" not in b or b["when"]==dict(choiceId=choice["id"],optionId=option["id"])}
    shots=subset["shotPlan"]["shots"]
    assert len(shots)==3 and shots[0]["startMs"]==0 and shots[-1]["endMs"]==10000
    assert all(s["endMs"]>s["startMs"] for s in shots)
    assert all(a["endMs"]==b["startMs"] for a,b in zip(shots,shots[1:]))
    f=registry["fileRegistry"][subset["file"]["assetId"]]
    assert all(s["narration"] in f["content"] and s["visual"] in f["content"] for s in shots)
    assert option["description"]==shots[0]["narration"]
    assert json.loads(subset['code']['code'])['format']=='9:16'
    c=subset["citation"]
    assert any(s["startMs"]==c["startMs"] and s["text"]=="Each step leaves a tiny trail of blue." for s in registry["sourceRegistry"][c["sourceId"]]["segments"])
    print("Verified",option["label"],f["name"])
for key,value in (("version",2),("blocks",[]),("role","user")):
    invalid=copy.deepcopy(msg)
    invalid[key]=value
    assert not validator.is_valid(invalid)
for b in [{"id":"test","type":"html","raw":"<span>no</span>"},{"id":"test","type":"file","assetId":"example","path":"/tmp/example"}]:
    invalid=copy.deepcopy(msg)
    invalid["blocks"].append(b)
    assert not validator.is_valid(invalid)
print("Passed schema, replay, negative cases and reference checks.")
