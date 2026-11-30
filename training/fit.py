"""Fit on two earlier seasons and evaluate on a separate season.
Usage: python training/fit.py train1.json train2.json holdout.json
Input files: openfootball/football.json, <season>/en.1.json.
"""
import json
import math
import sys
from collections import defaultdict
from itertools import groupby

def examples(path):
    matches = sorted(json.load(open(path))['matches'], key=lambda m: m['date'])
    table = defaultdict(lambda: [0, 0, 0])
    rows = []
    for _, group in groupby(matches, key=lambda m: m['date']):
        day = list(group)
        for match in day:
            h, a = [table[match[k]] for k in ('team1', 'team2')]
            if min(h[0], a[0]) < 4:
                continue
            goals = match.get('goals') or match['score']['ft']
            rows.append((goals, [
                ([1, venue, math.log((team[1]+7)/(team[0]+5)), math.log((opp[2]+7)/(opp[0]+5))],
                 (team[1]/team[0]+opp[2]/opp[0])/2)
                for team, opp, venue in ((h,a,1),(a,h,0))]))
        for match in day:
            x, y = match.get('goals') or match['score']['ft']
            for key, gf, ga in [('team1',x,y),('team2',y,x)]:
                t = table[match[key]]
                t[0] += 1
                t[1] += gf
                t[2] += ga
    return rows

def rate(weights, features):
    return math.exp(sum(w*x for w,x in zip(weights,features)))

train = examples(sys.argv[1]) + examples(sys.argv[2])
test = examples(sys.argv[3])
weights = [0.3,0,0,0]
for epoch in range(1500):
    gradient = [0.0]*4
    for goals, teams in train:
        for goal,(features,_) in zip(goals,teams):
            err = rate(weights,features)-goal
            for i,x in enumerate(features):
                gradient[i] += err*x
    weights = [w-0.12*g/(2*len(train)) for w,g in zip(weights,gradient)]

def score(use_model):
    correct = loss = 0
    for (x,y), sides in test:
        rates = [rate(weights,f) if use_model else baseline for f,baseline in sides]
        distributions = [[math.exp(-r)*r**n/math.factorial(n) for n in range(35)] for r in rates]
        p = [0,0,0]
        for i,v in enumerate(distributions[0]):
            for j,w in enumerate(distributions[1]):
                p[0 if i>j else 1 if i==j else 2] += v*w
        actual = 0 if x>y else 1 if x==y else 2
        correct += p.index(max(p)) == actual
        loss -= math.log(max(p[actual],1e-12))
    return {'correct':correct,'logLoss':loss/len(test)}

print(json.dumps({'weights':weights,'train':len(train),'tested':len(test),'baseline':score(False),'model':score(True)},indent=2))
