import {start} from "../../scripts/direct-checkout/feed";
import {transport} from "../unit/stripe-transport";
const mock=transport();
process.on("message",message=>{if(message==="settle")mock.paid();});
void start(mock.fetcher);
