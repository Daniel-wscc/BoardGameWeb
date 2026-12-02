import suite from './bloodBoundCases.cjs';
describe('Blood Bound authoritative rules and protocol', function(){
    for(const {name,fn} of suite.cases) it(name,fn);
});
